export type CheckStatus = "PASS" | "WARN" | "FAIL";

const REQUIRED_FIELDS = [
  "name", "skill_id", "category", "skill_type", "tier", "source", "description",
  "dependencies", "invocation", "context_strategy", "agent_compatibility",
  "upstream", "duplicates", "refactor_plan",
  "manifest", "quality_gate", "token_budget", "lifecycle", "review",
];
const MANIFEST_STATUS = ["draft", "migrated", "validated"];
const MANIFEST_VERSION = ["v1"];
const QG_STATUS = ["PASS", "WARN", "FAIL"];
const RISK_LEVELS = ["LOW", "MEDIUM", "HIGH"];
const CONTEXT_MODES = ["always_available", "load_on_demand", "manual_only"];
const LIFECYCLE_STATUS = ["Draft", "Review", "Experimental", "Active", "Deprecated", "Archive"];
const LEGACY_FIELDS = ["manifest_status", "quality_gate_status", "estimated_tokens", "last_reviewed"];
const CHECK_KEYS = ["C1", "C2", "C3", "C4", "C5", "C6"];

export interface RegistryCheckOutput {
  result: CheckStatus;
  errors: string[];
  warnings: string[];
  skill_count: number;
  checks: Record<string, CheckStatus>;
  details: Record<string, string[]>;
}

function inEnum(values: string[], v: unknown, label: string, errs: string[]): void {
  if (typeof v !== "string" || !values.includes(v)) {
    errs.push(`${label} 非法: ${String(v)}（允许: ${values.join("/")}）`);
  }
}

export function checkRegistry(registry: any, expectedSkillCount?: number): RegistryCheckOutput {
  const errors: string[] = [];
  const warnings: string[] = [];
  const details: Record<string, string[]> = {};
  const checks: Record<string, CheckStatus> = {};

  // R1 Schema 基础
  if (!registry || typeof registry !== "object") {
    errors.push("R1: registry 根结构非法（非对象）");
  }
  if (!Array.isArray(registry?.user_skills)) {
    errors.push("R1: 缺少 user_skills 列表");
  }
  checks.schema = errors.length ? "FAIL" : "PASS";

  const skills: any[] = Array.isArray(registry?.user_skills) ? registry.user_skills : [];
  const skillCount = skills.length;

  // R2 Skill Entry 完整性
  const entryErrs: string[] = [];
  for (const u of skills) {
    const missing = REQUIRED_FIELDS.filter((f) => u[f] === undefined);
    if (missing.length) {
      entryErrs.push(`${u?.name ?? u?.skill_id ?? "?"}: 缺失字段 ${missing.join(", ")}`);
    }
  }
  errors.push(...entryErrs);
  checks.entries = entryErrs.length ? "FAIL" : "PASS";
  details.entries = entryErrs;

  // R3 Manifest
  const mErrs: string[] = [];
  for (const u of skills) {
    const m = u.manifest;
    if (m === undefined) continue; // R2 已报
    inEnum(MANIFEST_STATUS, m.status, `${u.name}.manifest.status`, mErrs);
    inEnum(MANIFEST_VERSION, m.version, `${u.name}.manifest.version`, mErrs);
  }
  errors.push(...mErrs);
  checks.manifest = mErrs.length ? "FAIL" : "PASS";
  details.manifest = mErrs;

  // R4 Quality Gate
  const qErrs: string[] = [];
  for (const u of skills) {
    const q = u.quality_gate;
    if (q === undefined) continue; // R2 已报
    inEnum(QG_STATUS, q.status, `${u.name}.quality_gate.status`, qErrs);
    inEnum(RISK_LEVELS, q.risk_level, `${u.name}.quality_gate.risk_level`, qErrs);
    if (q.checks && typeof q.checks === "object") {
      for (const k of CHECK_KEYS) {
        if (!q.checks[k] || !["PASS", "WARN", "FAIL"].includes(q.checks[k].status)) {
          qErrs.push(`${u.name}.quality_gate.checks.${k} 缺失或非法`);
        }
      }
    } else {
      qErrs.push(`${u.name}.quality_gate.checks 缺失`);
    }
  }
  errors.push(...qErrs);
  checks.quality_gate = qErrs.length ? "FAIL" : "PASS";
  details.quality_gate = qErrs;

  // R5 Token Budget
  const tErrs: string[] = [];
  for (const u of skills) {
    const tb = u.token_budget;
    if (tb === undefined) continue;
    for (const f of ["estimated_tokens", "estimation_method", "default_context_cost", "context_mode"]) {
      if (tb[f] === undefined) tErrs.push(`${u.name}.token_budget.${f} 缺失`);
    }
    inEnum(CONTEXT_MODES, tb.context_mode, `${u.name}.token_budget.context_mode`, tErrs);
  }
  errors.push(...tErrs);
  checks.token_budget = tErrs.length ? "FAIL" : "PASS";
  details.token_budget = tErrs;

  // R6 Lifecycle
  const lErrs: string[] = [];
  for (const u of skills) {
    inEnum(LIFECYCLE_STATUS, u.lifecycle?.status, `${u.name}.lifecycle.status`, lErrs);
  }
  errors.push(...lErrs);
  checks.lifecycle = lErrs.length ? "FAIL" : "PASS";
  details.lifecycle = lErrs;

  // R7 Registry Integrity
  const iErrs: string[] = [];
  const seen = new Map<string, string>();
  for (const u of skills) {
    // 同一条目内 name 与 skill_id 相同（如平台治理技能）只登记一次，避免误报
    const keys = [...new Set([u.skill_id, u.name].filter((k) => k !== undefined))];
    for (const key of keys) {
      if (seen.has(key)) iErrs.push(`重复 ${key}: ${seen.get(key)} 与 ${u.name ?? "?"}`);
      else seen.set(key, u.name ?? key);
    }
  }
  if (expectedSkillCount !== undefined && skillCount !== expectedSkillCount) {
    warnings.push(`R7: skill 数量 ${skillCount} != 期望 ${expectedSkillCount}`);
  }
  errors.push(...iErrs);
  checks.integrity = iErrs.length ? "FAIL" : "PASS";
  details.integrity = iErrs;

  // R8 Legacy Field Detection
  const legacyWarns: string[] = [];
  for (const u of skills) {
    for (const f of LEGACY_FIELDS) {
      if (u[f] !== undefined) legacyWarns.push(`Legacy field detected: ${u.name}.${f}`);
    }
  }
  warnings.push(...legacyWarns);
  checks.legacy_fields = legacyWarns.length ? "WARN" : "PASS";
  details.legacy_fields = legacyWarns;

  const result: CheckStatus = errors.length ? "FAIL" : warnings.length ? "WARN" : "PASS";
  return { result, errors, warnings, skill_count: skillCount, checks, details };
}
