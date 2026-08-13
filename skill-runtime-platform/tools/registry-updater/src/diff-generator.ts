export interface Change {
  field: string;
  old: unknown;
  new: unknown;
  source: "skill-check";
  reason: string;
}

export interface ManualReview {
  field: string;
  old: unknown;
  proposed: unknown;
  reason: "MANUAL_REVIEW_REQUIRED";
}

function getPath(obj: any, path: string): unknown {
  return path.split(".").reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

function legacyGet(entry: any, paths: string[]): unknown {
  for (const p of paths) {
    const v = getPath(entry, p);
    if (v !== undefined) return v;
  }
  return undefined;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a && b && typeof a === "object" && typeof b === "object") {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

interface FieldSpec {
  field: string;
  newVal: unknown;
  legacy: string[];
}

/**
 * 对比 registry 旧值与 skill-check 映射值，生成自动字段变更。
 * 规则：skill-check > registry 旧值（含 v1.1 旧字段名兼容）。
 */
export function diffFields(entry: any, mapped: any): Change[] {
  const specs: FieldSpec[] = [
    { field: "manifest.status", newVal: mapped.manifest.status, legacy: ["manifest.status", "manifest_status.status"] },
    { field: "manifest.version", newVal: mapped.manifest.version, legacy: ["manifest.version", "manifest_status.version"] },
    { field: "quality_gate.status", newVal: mapped.quality_gate.status, legacy: ["quality_gate.status", "quality_gate_status.status"] },
    { field: "quality_gate.risk_level", newVal: mapped.quality_gate.risk_level, legacy: ["quality_gate.risk_level", "quality_gate_status.risk_level"] },
    { field: "quality_gate.checked_by", newVal: mapped.quality_gate.checked_by, legacy: ["quality_gate.checked_by", "quality_gate_status.checked_by"] },
    { field: "quality_gate.checked_at", newVal: mapped.quality_gate.checked_at, legacy: ["quality_gate.checked_at"] },
    { field: "quality_gate.checks", newVal: mapped.quality_gate.checks, legacy: ["quality_gate.checks"] },
    { field: "quality_gate.warnings", newVal: mapped.quality_gate.warnings, legacy: ["quality_gate.warnings"] },
    { field: "quality_gate.recommendations", newVal: mapped.quality_gate.recommendations, legacy: ["quality_gate.recommendations"] },
    { field: "token_budget.estimated_tokens", newVal: mapped.token_budget.estimated_tokens, legacy: ["token_budget.estimated_tokens"] },
    { field: "token_budget.estimation_method", newVal: mapped.token_budget.estimation_method, legacy: ["token_budget.estimation_method"] },
    { field: "token_budget.default_context_cost", newVal: mapped.token_budget.default_context_cost, legacy: ["token_budget.default_context_cost"] },
    { field: "token_budget.context_mode", newVal: mapped.token_budget.context_mode, legacy: ["token_budget.context_mode"] },
  ];
  const changes: Change[] = [];
  for (const s of specs) {
    if (s.newVal === undefined) continue;
    // v1.2 目标路径缺失 → 视为变更（即使 legacy 字段值相同，也需物化 v1.2 字段）
    const current = getPath(entry, s.field);
    const displayOld = current !== undefined ? current : legacyGet(entry, s.legacy);
    if (current === undefined || !deepEqual(current, s.newVal)) {
      changes.push({
        field: s.field,
        old: displayOld ?? null,
        new: s.newVal,
        source: "skill-check",
        reason: "skill-check > registry old",
      });
    }
  }
  return changes;
}

/**
 * 人工字段冲突检测：当提供 skill.yaml 且其人工字段与 registry 不一致时，
 * 报告 MANUAL_REVIEW_REQUIRED（不自动修改）。
 */
export function detectManualConflicts(entry: any, skillYaml: any): ManualReview[] {
  if (!skillYaml) return [];
  const out: ManualReview[] = [];
  const ctxStrategy = skillYaml.context?.strategy;
  if (ctxStrategy !== undefined && entry.context_strategy !== undefined && ctxStrategy !== entry.context_strategy) {
    out.push({
      field: "context_strategy",
      old: entry.context_strategy,
      proposed: ctxStrategy,
      reason: "MANUAL_REVIEW_REQUIRED",
    });
  }
  const deps = skillYaml.dependencies;
  if (deps !== undefined && entry.dependencies !== undefined && !deepEqual(deps, entry.dependencies)) {
    out.push({
      field: "dependencies",
      old: entry.dependencies,
      proposed: deps,
      reason: "MANUAL_REVIEW_REQUIRED",
    });
  }
  return out;
}
