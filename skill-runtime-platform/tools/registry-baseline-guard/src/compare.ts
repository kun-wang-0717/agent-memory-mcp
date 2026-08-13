import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import yaml from "js-yaml";

export type Result = "PASS" | "WARN" | "BLOCK";
export type Category = "AUTO_ALLOWED" | "REVIEW_REQUIRED" | "BLOCKED";
export type Risk = "low" | "medium" | "high";

export interface Change {
  skill_id: string;
  field: string;
  classification: Category;
  old_value: unknown;
  new_value: unknown;
  risk: Risk;
  action: string;
}

export interface CompareOutput {
  tool_version: string;
  baseline_version: string;
  checked_at: string;
  result: Result;
  registry: { baseline_hash: string; current_hash: string; hash_changed: boolean };
  summary: { changes: number; auto_allowed: number; review_required: number; blocked: number };
  changes: Change[];
  checks: Record<string, string>;
}

export const TOOL_VERSION = "2.0.0";

const ACTION: Record<Category, string> = {
  AUTO_ALLOWED: "allowed: 自动允许（apply 后记录即可）",
  REVIEW_REQUIRED: "review: 需人工确认后放行",
  BLOCKED: "block: 需人工审批后才能放行",
};
const RISK: Record<Category, Risk> = { AUTO_ALLOWED: "low", REVIEW_REQUIRED: "medium", BLOCKED: "high" };

function sha256File(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

function dirHash(root: string): string {
  const h = createHash("sha256");
  const walk = (d: string): void => {
    const entries = readdirSync(d, { withFileTypes: true });
    const files = entries.filter((e) => e.isFile()).map((e) => e.name).sort();
    for (const fn of files) {
      const p = join(d, fn);
      h.update(p.slice(root.length + 1));
      h.update("\0");
      h.update(readFileSync(p));
    }
    for (const e of entries) {
      if (e.isDirectory() && e.name !== "node_modules") walk(join(d, e.name));
    }
  };
  walk(root);
  return h.digest("hex");
}

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function push(changes: Change[], skillId: string, field: string, cat: Category, oldV: unknown, newV: unknown): void {
  if (!deepEqual(oldV, newV)) {
    changes.push({ skill_id: skillId, field, classification: cat, old_value: oldV, new_value: newV, risk: RISK[cat], action: ACTION[cat] });
  }
}

function isV2(baseline: any): boolean {
  const s = baseline.skills?.[0];
  return !!s && ("manual_fields" in s || "review" in s || "manifest" in s);
}

export function compareRegistry(baseline: any, registryPath: string, schemaPath?: string, approvedManualFields: string[] = []): CompareOutput {
  const registry = yaml.load(readFileSync(registryPath, "utf8")) as any;
  const currentHash = sha256File(registryPath);
  const baselineHash = baseline.registry?.sha256 ?? "";
  const changes: Change[] = [];
  const checks: Record<string, string> = {};
  const v2 = isV2(baseline);

  checks["registry_hash"] = currentHash !== baselineHash ? "CHANGED" : "UNCHANGED";

  let schemaOk = true;
  if (schemaPath) {
    const schema = yaml.load(readFileSync(schemaPath, "utf8")) as any;
    const cur = String(schema?.schema_version ?? "");
    const base = String(baseline.registry?.schema_version ?? "");
    schemaOk = cur === base || `v${cur}` === base || cur === base.replace(/^v/, "");
    if (!schemaOk) push(changes, "*", "schema_version", "BLOCKED", base, cur);
  }
  checks["schema_version"] = schemaOk ? "PASS" : "BLOCK";

  const baselineSkills: any[] = baseline.skills ?? [];
  const curSkills: any[] = registry.user_skills ?? [];
  const curById = new Map(curSkills.map((u: any) => [u.skill_id, u]));

  const baseCount = Number(baseline.registry?.skill_count ?? baselineSkills.length);
  const curCount = curSkills.length;
  if (curCount !== baseCount) push(changes, "*", "skill_count", "BLOCKED", baseCount, curCount);
  checks["skill_count"] = curCount === baseCount ? "PASS" : "BLOCK";

  const baseIds = new Set(baselineSkills.map((s: any) => s.skill_id));
  const curIds = new Set(curSkills.map((u: any) => u.skill_id));
  for (const id of baseIds) if (!curIds.has(id)) push(changes, id, "skill_id", "BLOCKED", id, null);
  for (const id of curIds) if (!baseIds.has(id)) push(changes, id, "skill_id", "BLOCKED", null, id);
  checks["skill_id_set"] = baseIds.size === curIds.size && [...baseIds].every((i) => curIds.has(i)) ? "PASS" : "BLOCK";

  for (const b of baselineSkills) {
    const cur = curById.get(b.skill_id);
    if (!cur) continue;
    push(changes, b.skill_id, "current_path", "BLOCKED", b.current_path, cur.current_path);
    if (v2) {
      push(changes, b.skill_id, "manifest", "AUTO_ALLOWED", b.manifest, cur.manifest);
      push(changes, b.skill_id, "quality_gate", "AUTO_ALLOWED", b.quality_gate, cur.quality_gate);
      push(changes, b.skill_id, "token_budget", "AUTO_ALLOWED", b.token_budget, cur.token_budget);
      push(changes, b.skill_id, "lifecycle", "REVIEW_REQUIRED", b.lifecycle, cur.lifecycle); // R13
      push(changes, b.skill_id, "review", "REVIEW_REQUIRED", b.review, cur.review); // R11
      // R12 manual_fields：按子字段逐项分类；已批准字段降级为 REVIEW_REQUIRED
      const bm = b.manual_fields ?? {};
      const cm = pickManual(cur);
      for (const key of new Set([...Object.keys(bm), ...Object.keys(cm)])) {
        if (!deepEqual(bm[key], cm[key])) {
          const cat: Category = approvedManualFields.includes(key) ? "REVIEW_REQUIRED" : "BLOCKED";
          push(changes, b.skill_id, `manual_fields.${key}`, cat, bm[key], cm[key]);
        }
      }
    } else {
      push(changes, b.skill_id, "manifest_version", "AUTO_ALLOWED", b.manifest_version, cur.manifest?.version);
      push(changes, b.skill_id, "quality_gate_status", "AUTO_ALLOWED", b.quality_gate_status, cur.quality_gate?.status);
      push(changes, b.skill_id, "token_budget", "AUTO_ALLOWED", b.token_budget, cur.token_budget);
      push(changes, b.skill_id, "lifecycle_status", "REVIEW_REQUIRED", b.lifecycle_status, cur.lifecycle?.status); // R13 (v1 字段)
    }
    if (b.skill_hash && cur.current_path) {
      try {
        const h = dirHash(cur.current_path);
        if (h !== b.skill_hash) push(changes, b.skill_id, "skill_hash", "REVIEW_REQUIRED", b.skill_hash.slice(0, 12), h.slice(0, 12));
      } catch { /* path 不可访问时跳过 */ }
    }
    if (b.skill_yaml_hash && cur.current_path) {
      try {
        const h = sha256File(join(cur.current_path, "skill.yaml"));
        if (h !== b.skill_yaml_hash) push(changes, b.skill_id, "skill_yaml_hash", "REVIEW_REQUIRED", b.skill_yaml_hash.slice(0, 12), h.slice(0, 12));
      } catch { /* 缺失时跳过 */ }
    }
  }

  checks["lifecycle"] = changes.some((c) => c.field === "lifecycle" || c.field === "lifecycle_status") ? "REVIEW" : "PASS";
  checks["review"] = changes.some((c) => c.field === "review") ? "REVIEW" : "PASS";
  checks["manual_fields"] = changes.some((c) => c.field === "manual_fields") ? "BLOCK" : "PASS";
  checks["quality_gate"] = changes.some((c) => c.field === "quality_gate" || c.field === "quality_gate_status") ? "AUTO_ALLOWED" : "PASS";
  checks["token_budget"] = changes.some((c) => c.field === "token_budget") ? "AUTO_ALLOWED" : "PASS";
  checks["manifest"] = changes.some((c) => c.field === "manifest" || c.field === "manifest_version") ? "AUTO_ALLOWED" : "PASS";
  checks["skill_hash"] = changes.some((c) => c.field === "skill_hash") ? "REVIEW" : "PASS";
  checks["skill_yaml_hash"] = changes.some((c) => c.field === "skill_yaml_hash") ? "REVIEW" : "PASS";
  checks["current_path"] = changes.some((c) => c.field === "current_path") ? "BLOCK" : "PASS";

  const blocked = changes.filter((c) => c.classification === "BLOCKED").length;
  const review = changes.filter((c) => c.classification === "REVIEW_REQUIRED").length;
  const auto = changes.filter((c) => c.classification === "AUTO_ALLOWED").length;
  const result: Result = blocked > 0 ? "BLOCK" : changes.length > 0 ? "WARN" : "PASS";
  return {
    tool_version: TOOL_VERSION,
    baseline_version: baseline.baseline_version ?? "v1",
    checked_at: new Date().toISOString(),
    result,
    registry: { baseline_hash: baselineHash, current_hash: currentHash, hash_changed: currentHash !== baselineHash },
    summary: { changes: changes.length, auto_allowed: auto, review_required: review, blocked },
    changes,
    checks,
  };
}

function pickManual(cur: any): Record<string, unknown> {
  const fields = ["category", "description", "dependencies", "invocation", "context_strategy", "agent_compatibility", "tier", "upstream"];
  const out: Record<string, unknown> = {};
  for (const f of fields) if (cur[f] !== undefined) out[f] = cur[f];
  return out;
}
