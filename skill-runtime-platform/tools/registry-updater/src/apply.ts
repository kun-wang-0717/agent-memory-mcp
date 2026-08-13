import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import yaml from "js-yaml";

export type ApplyStatus = "APPLIED" | "ALREADY_APPLIED" | "DRY_RUN" | "FAILED" | "CONFIRMATION_REQUIRED";

export interface ApplyChange {
  skill_id: string;
  field: string;
  old: unknown;
  new: unknown;
  source: string;
  reason: string;
}

export interface ApplyResult {
  status: ApplyStatus;
  message: string;
  registry_path: string;
  plan_path: string;
  backup_path?: string;
  before_hash?: string;
  after_hash?: string;
  skills_modified: number;
  fields_modified: number;
  changes: ApplyChange[];
  validation: "PASS" | "FAIL";
  rollback?: { restored: boolean; error?: string; report_path?: string };
}

export interface ApplyOptions {
  registryPath: string;
  planPath: string;
  backupDir: string;
  confirm: boolean;
  dryRun: boolean;
}

const ALLOWED_PREFIXES = ["manifest.", "quality_gate.", "token_budget."];
const MANIFEST_ONLY = new Set(["manifest.status", "manifest.version"]);

function sha256File(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

function getPath(obj: any, path: string): unknown {
  return path.split(".").reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

function setPath(obj: any, path: string, val: unknown): void {
  const keys = path.split(".");
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (cur[keys[i]] == null) cur[keys[i]] = {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = val;
}

function findEntry(registry: any, skillId: string): any {
  return (registry.user_skills ?? []).find((u: any) => u.name === skillId || u.skill_id === skillId);
}

function fail(message: string): ApplyResult {
  return {
    status: "FAILED",
    message,
    registry_path: "",
    plan_path: "",
    skills_modified: 0,
    fields_modified: 0,
    changes: [],
    validation: "FAIL",
  };
}

function writeApplyReport(result: ApplyResult, backupDir: string): void {
  const L: string[] = [];
  L.push("# REGISTRY_APPLY_REPORT\n");
  L.push(`- 执行时间: ${new Date().toISOString()}`);
  L.push(`- 输入 plan: ${result.plan_path}`);
  L.push(`- 修改 skill 数量: ${result.skills_modified}`);
  L.push(`- 修改字段数量: ${result.fields_modified}`);
  L.push(`- backup 路径: ${result.backup_path ?? "无（未产生变更）"}`);
  L.push(`- before hash: ${result.before_hash ?? "-"}`);
  L.push(`- after hash: ${result.after_hash ?? "-"}`);
  L.push(`- validation: ${result.validation}`);
  L.push("");
  L.push("## Changes");
  if (result.changes.length === 0) L.push("- 无");
  for (const c of result.changes) {
    L.push(`- ${c.skill_id} ${c.field}: ${JSON.stringify(c.old)} → ${JSON.stringify(c.new)}（${c.reason}）`);
  }
  writeFileSync(join(backupDir, "REGISTRY_APPLY_REPORT.md"), L.join("\n"), "utf8");
}

function rollback(backupPath: string, registryPath: string, error: string): ApplyResult {
  copyFileSync(backupPath, registryPath);
  const reportPath = join(requireDir(backupPath), "REGISTRY_APPLY_ROLLBACK_REPORT.md");
  const L: string[] = [];
  L.push("# REGISTRY_APPLY_ROLLBACK_REPORT\n");
  L.push(`- 执行时间: ${new Date().toISOString()}`);
  L.push(`- 触发原因: ${error}`);
  L.push(`- 恢复来源: ${backupPath}`);
  L.push(`- 恢复目标: ${registryPath}`);
  L.push(`- 恢复后 hash: ${sha256File(registryPath)}`);
  L.push("- 状态: 已自动恢复备份");
  writeFileSync(reportPath, L.join("\n"), "utf8");
  return {
    status: "FAILED",
    message: `FAILED: ${error}；已自动回滚`,
    registry_path: registryPath,
    plan_path: "",
    skills_modified: 0,
    fields_modified: 0,
    changes: [],
    validation: "FAIL",
    rollback: { restored: true, error, report_path: reportPath },
  };
}

function requireDir(p: string): string {
  const idx = p.lastIndexOf("\\");
  return idx >= 0 ? p.slice(0, idx) : ".";
}

/**
 * Apply v1：plan 驱动，备份-校验-应用-审计，失败自动回滚。
 * 流程：skill-check → plan → review → apply。
 */
export function applyPlan(o: ApplyOptions): ApplyResult {
  const result: ApplyResult = {
    status: "FAILED",
    message: "",
    registry_path: o.registryPath,
    plan_path: o.planPath,
    skills_modified: 0,
    fields_modified: 0,
    changes: [],
    validation: "PASS",
  };

  // 1. 安全确认
  if (!o.confirm) {
    return { ...result, status: "CONFIRMATION_REQUIRED", message: "CONFIRMATION_REQUIRED: 需要 --confirm 才能执行 apply" };
  }

  // 2. 解析输入（YAML 解析失败 → 禁止修改）
  let registry: any;
  let plan: any;
  try {
    registry = yaml.load(readFileSync(o.registryPath, "utf8"));
  } catch (e) {
    return fail(`registry YAML 解析失败: ${String(e)}`);
  }
  try {
    plan = yaml.load(readFileSync(o.planPath, "utf8"));
  } catch (e) {
    return fail(`plan YAML 解析失败: ${String(e)}`);
  }

  // 3. plan schema 校验
  if (plan?.summary?.validation !== "PASS") {
    return fail("plan validation 非 PASS，禁止 apply");
  }
  const skills = plan?.skills ?? [];
  if (!Array.isArray(skills) || skills.length === 0) {
    return fail("plan 无 skills 条目");
  }
  const allChanges: ApplyChange[] = skills.flatMap((s: any) =>
    (s.changes ?? []).map((c: any) => ({
      skill_id: s.skill_id,
      field: String(c.field ?? ""),
      old: c.old,
      new: c.new,
      source: c.source ?? "skill-check",
      reason: c.reason ?? "",
    })),
  );
  if (allChanges.length === 0) {
    return { ...result, status: "ALREADY_APPLIED", message: "ALREADY_APPLIED: plan 无变更" };
  }

  // 4. 允许字段 + skill 存在 + manual_review 为空
  for (const c of allChanges) {
    if (!ALLOWED_PREFIXES.some((p) => c.field.startsWith(p))) {
      return fail(`禁止修改字段: ${c.field}（仅允许 manifest./quality_gate./token_budget.）`);
    }
    if (c.field.startsWith("manifest.") && !MANIFEST_ONLY.has(c.field)) {
      return fail(`manifest 仅允许 status/version: ${c.field}`);
    }
  }
  for (const s of skills) {
    if ((s.manual_review ?? []).length > 0) {
      return fail(`skill ${s.skill_id} 存在 MANUAL_REVIEW_REQUIRED，禁止 apply`);
    }
    if (!findEntry(registry, s.skill_id)) {
      return fail(`skill_id 不存在于 registry: ${s.skill_id}`);
    }
  }

  // 5. 幂等过滤
  const pending = allChanges.filter((c) => {
    const entry = findEntry(registry, c.skill_id);
    return JSON.stringify(getPath(entry, c.field)) !== JSON.stringify(c.new);
  });
  if (pending.length === 0) {
    return { ...result, status: "ALREADY_APPLIED", message: "ALREADY_APPLIED: 0 changes（plan 已应用）" };
  }
  result.changes = pending;
  result.fields_modified = pending.length;
  result.skills_modified = new Set(pending.map((c) => c.skill_id)).size;

  // 6. dry-run：只模拟，不写文件
  if (o.dryRun) {
    return { ...result, status: "DRY_RUN", message: `DRY_RUN: 将修改 ${pending.length} 个字段（未写文件）` };
  }

  // 7. 备份 + before hash
  mkdirSync(o.backupDir, { recursive: true });
  const beforeHash = sha256File(o.registryPath);
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = join(o.backupDir, `registry.yaml.${ts}.bak`);
  copyFileSync(o.registryPath, backupPath);
  writeFileSync(join(o.backupDir, `registry.yaml.${ts}.sha256`), beforeHash, "utf8");
  result.backup_path = backupPath;
  result.before_hash = beforeHash;

  // 8. 应用（含 hash 异常检测与写入后解析校验）
  try {
    if (sha256File(o.registryPath) !== beforeHash) {
      throw new Error("HASH_ANOMALY: registry 在备份后被修改");
    }
    for (const c of pending) {
      setPath(findEntry(registry, c.skill_id), c.field, c.new);
    }
    const out = yaml.dump(registry, { noRefs: true, lineWidth: 100 });
    if (process.env.REGISTRY_UPDATER_TEST_FAIL_AFTER_BACKUP === "1") {
      throw new Error("TEST_FAIL_AFTER_BACKUP（模拟写入失败）");
    }
    writeFileSync(o.registryPath, out, "utf8");
    yaml.load(readFileSync(o.registryPath, "utf8")); // 写入后解析校验
  } catch (e) {
    return rollback(backupPath, o.registryPath, String(e));
  }

  result.after_hash = sha256File(o.registryPath);
  result.status = "APPLIED";
  result.message = `APPLIED: ${pending.length} 个字段已写入（${result.skills_modified} 个 skill）`;
  writeApplyReport(result, o.backupDir);
  return result;
}
