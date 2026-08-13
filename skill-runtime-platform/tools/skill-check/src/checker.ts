import { structureCheck, referenceCheck } from "./structure-checker.ts";
import { manifestCheck, invocationCheck } from "./manifest-checker.ts";
import { tokenCheck, type TokenMode } from "./token-checker.ts";
import { dependencyCheck } from "./dependency-checker.ts";

export type Status = "PASS" | "WARN" | "FAIL";
export type WarningType = "token" | "dependency" | "structure" | "compatibility" | "configuration";
export type RiskLevel = "LOW" | "MEDIUM" | "HIGH";
export type Priority = "P0" | "P1" | "P2";

export interface Warning {
  check: string;
  warning_type: WarningType;
  message: string;
  reason: string;
  impact: string;
  mitigation: string;
}

export interface CheckResult {
  status: Status;
  details: string;
  issues: string[];
  warnings: Warning[];
}

export interface Recommendation {
  priority: Priority;
  action: string;
}

export interface TokenBudget {
  estimation_method: string;
  estimated_tokens: number;
  context_cost: string;
  sk_md_bytes: number;
  sk_md_kb: number;
  context_strategy: string;
  default_context_cost: number;
}

export interface CheckOptions {
  registryPath?: string;
  tokenMode?: TokenMode;
}

export interface SkillCheckOutput {
  skill_id: string;
  path: string;
  checked_at: string;
  tool_version: string;
  result: Status;
  risk_level: RiskLevel;
  checks: Record<string, CheckResult>;
  token_budget: TokenBudget;
  warnings: Warning[];
  recommendations: Recommendation[];
}

export const TOOL_VERSION = "1.1.0";

export function overallStatus(checks: Record<string, CheckResult>): Status {
  if (Object.values(checks).some((c) => c.status === "FAIL")) return "FAIL";
  if (Object.values(checks).some((c) => c.status === "WARN")) return "WARN";
  return "PASS";
}

export function riskLevelOf(checks: Record<string, CheckResult>, budget: TokenBudget): RiskLevel {
  const hasFail = Object.values(checks).some((c) => c.status === "FAIL");
  if (hasFail || budget.sk_md_bytes > 16384) return "HIGH";
  const tokenLarge = budget.estimated_tokens > 15000;
  const depMissing = checks.C4?.warnings.some((w) => w.warning_type === "dependency");
  if (tokenLarge || depMissing) return "MEDIUM";
  return "LOW";
}

function skillIdOf(skillPath: string): string {
  return skillPath.split(/[\\/]/).pop() ?? skillPath;
}

function recommendationsFrom(checks: Record<string, CheckResult>, budget: TokenBudget): Recommendation[] {
  const recs: Recommendation[] = [];
  for (const c of Object.values(checks)) {
    if (c.status === "FAIL") {
      for (const i of c.issues) recs.push({ priority: "P0", action: `修复 FAIL: ${i}` });
    }
  }
  if (budget.sk_md_bytes > 16384) recs.push({ priority: "P0", action: "SKILL.md 超 16KB，必须拆分 references" });
  if (budget.estimated_tokens > 15000) {
    recs.push({ priority: "P0", action: `large token（≈${budget.estimated_tokens.toLocaleString()}），拆分 references 并保持 manual_only` });
  }
  for (const c of Object.values(checks)) {
    for (const w of c.warnings) {
      if (w.warning_type === "configuration") recs.push({ priority: "P1", action: `统一配置口径: ${w.message}` });
      if (w.warning_type === "dependency") recs.push({ priority: "P1", action: `补齐依赖声明: ${w.message}` });
    }
  }
  for (const c of Object.values(checks)) {
    if (c.status === "WARN" && c.warnings.every((w) => w.warning_type === "structure")) {
      for (const i of c.issues) recs.push({ priority: "P2", action: `结构优化: ${i}` });
    }
  }
  if (recs.length === 0) recs.push({ priority: "P2", action: "无需修改，符合 Manifest v1 与 Quality Gate。" });
  const order = { P0: 0, P1: 1, P2: 2 };
  recs.sort((a, b) => order[a.priority] - order[b.priority]);
  return recs;
}

export function runCheck(skillPath: string, options: CheckOptions = {}): SkillCheckOutput {
  const c1 = structureCheck(skillPath);
  const c2 = manifestCheck(skillPath);
  const c3 = invocationCheck(skillPath);
  const c4 = dependencyCheck(skillPath, options.registryPath);
  const c5 = tokenCheck(skillPath, options.tokenMode ?? "ascii");
  const c6 = referenceCheck(skillPath);
  const checks: Record<string, CheckResult> = {
    C1: c1,
    C2: c2,
    C3: c3,
    C4: c4,
    C5: c5.result,
    C6: c6,
  };
  const warnings = Object.values(checks).flatMap((c) => c.warnings);
  return {
    skill_id: skillIdOf(skillPath),
    path: skillPath,
    checked_at: new Date().toISOString(),
    tool_version: TOOL_VERSION,
    result: overallStatus(checks),
    risk_level: riskLevelOf(checks, c5.budget),
    checks,
    token_budget: c5.budget,
    warnings,
    recommendations: recommendationsFrom(checks, c5.budget),
  };
}
