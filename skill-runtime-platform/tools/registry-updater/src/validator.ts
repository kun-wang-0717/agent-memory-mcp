import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import type { MappedFields } from "./mapper.ts";

export interface ValidationResult {
  status: "PASS" | "FAIL";
  errors: string[];
}

function loadSchema(): any {
  const here = dirname(fileURLToPath(import.meta.url));
  return yaml.load(readFileSync(join(here, "..", "schemas", "registry-schema-v1.2.yaml"), "utf8"));
}

function isIn(values: string[], v: unknown): boolean {
  return typeof v === "string" && values.includes(v);
}

/**
 * 校验 skill-check 映射后的治理字段是否符合 Registry Schema v1.2。
 * 失败时禁止生成 apply 结果（plan.validation.status = FAIL）。
 */
export function validateGovernance(m: MappedFields): ValidationResult {
  const schema = loadSchema();
  const errors: string[] = [];
  const qg = schema.quality_gate;
  if (!isIn(qg.status, m.quality_gate.status)) errors.push(`quality_gate.status 非法: ${m.quality_gate.status}`);
  if (!isIn(qg.risk_level, m.quality_gate.risk_level)) errors.push(`quality_gate.risk_level 非法: ${m.quality_gate.risk_level}`);
  for (const key of ["C1", "C2", "C3", "C4", "C5", "C6"]) {
    const s = m.quality_gate.checks[key]?.status;
    if (!isIn(qg.checks[key], s)) errors.push(`quality_gate.checks.${key}.status 非法: ${s}`);
  }
  for (const w of m.quality_gate.warnings) {
    if (!isIn(qg.warnings[0].type, w.type)) errors.push(`quality_gate.warnings.type 非法: ${w.type}`);
    if (!w.message || !w.impact || !w.mitigation) errors.push("quality_gate.warnings 缺少 message/impact/mitigation");
  }
  for (const r of m.quality_gate.recommendations) {
    if (!isIn(qg.recommendations[0].priority, r.priority)) errors.push(`quality_gate.recommendations.priority 非法: ${r.priority}`);
  }
  const tb = schema.token_budget;
  if (!isIn(tb.estimation_method, m.token_budget.estimation_method)) {
    errors.push(`token_budget.estimation_method 非法: ${m.token_budget.estimation_method}`);
  }
  if (!isIn(tb.context_mode, m.token_budget.context_mode)) {
    errors.push(`token_budget.context_mode 非法: ${m.token_budget.context_mode}`);
  }
  if (typeof m.token_budget.estimated_tokens !== "number" || Number.isNaN(m.token_budget.estimated_tokens)) {
    errors.push("token_budget.estimated_tokens 非数字");
  }
  if (m.manifest.status !== undefined && !isIn(schema.manifest.status, m.manifest.status)) {
    errors.push(`manifest.status 非法: ${m.manifest.status}`);
  }
  return { status: errors.length ? "FAIL" : "PASS", errors };
}
