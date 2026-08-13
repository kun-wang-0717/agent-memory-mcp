export type Result = "PASS" | "WARN" | "BLOCK";

export interface SkillAdapterResult {
  skill_id: string;
  name: string;
  adapter_status: Result;
  risk_level: string;
  invocation_mode: string;
  context_mode: string;
  adapter_mode: string;
  dependency_status: string;
  review_status: string;
  warnings: string[];
  recommendations: string[];
}

export interface AdapterCheckOutput {
  tool_version: string;
  checked_at: string;
  registry_hash: string;
  baseline_hash: string;
  baseline_synced: boolean;
  result: Result;
  skills: SkillAdapterResult[];
}

export const TOOL_VERSION = "1.0.0";

const VALID_CONTEXT = ["manual_only", "load_on_demand", "always_available"];

function modeFromContext(s: string): string {
  if (s === "always_available") return "always";
  if (s === "load_on_demand") return "on_demand";
  return "manual";
}

export function checkSkill(u: any, knownIds: Set<string>): SkillAdapterResult {
  const warnings: string[] = [];
  const recommendations: string[] = [];
  const blocked: string[] = [];
  const skill_id = u.skill_id ?? u.name;

  // A1 manifest.version
  const manifestV = u.manifest?.version;
  if (manifestV !== "v1") {
    blocked.push(`A1 manifest.version=${String(manifestV)}（必须 v1）`);
    recommendations.push("按 Manifest v1 补齐 manifest.version=v1");
  }

  // A2 quality_gate.status
  const qg = u.quality_gate?.status;
  if (qg === "FAIL") {
    blocked.push("A2 quality_gate.status=FAIL（阻断）");
    recommendations.push("修复 Quality Gate FAIL 后再适配");
  } else if (qg !== "PASS" && qg !== "WARN") {
    warnings.push(`A2 quality_gate.status=${String(qg)}（允许 PASS/WARN）`);
  }

  // A3 risk_level
  const risk = u.quality_gate?.risk_level ?? "LOW";
  if (risk === "HIGH") {
    warnings.push("A3 risk_level=HIGH（需要人工确认）");
    recommendations.push("高风险技能：部署前需人工确认");
  } else if (risk === "MEDIUM") {
    warnings.push("A3 risk_level=MEDIUM（记录 warning）");
  }

  // A4 invocation / context
  const invMode = u.invocation?.mode ?? "unknown";
  const ctx = u.context_strategy ?? "unknown";
  if (!VALID_CONTEXT.includes(ctx)) {
    blocked.push(`A4 context_strategy=${ctx} 非法`);
  }
  if (invMode === "manual" && ctx !== "manual_only") {
    warnings.push(`A4 invocation.mode=manual 但 context_strategy=${ctx}`);
    recommendations.push("manual 调用应与 manual_only 上下文一致");
  }
  if (ctx === "always_available" && (u.token_budget?.default_context_cost ?? 0) === 0) {
    warnings.push("A4 always_available 但 default_context_cost=0");
  }
  const adapter_mode = modeFromContext(ctx);

  // A5 token_budget
  const tb = u.token_budget ?? {};
  const est = Number(tb.estimated_tokens ?? 0);
  if (!(est > 0)) {
    blocked.push("A5 token_budget.estimated_tokens 缺失或为 0");
  }
  const cm = tb.context_mode ?? "unknown";
  if (!VALID_CONTEXT.includes(cm)) {
    blocked.push(`A5 token_budget.context_mode=${cm} 非法`);
  }
  if (cm !== ctx) {
    warnings.push(`A5 context_mode=${cm} 与 context_strategy=${ctx} 不一致`);
  }

  // A6 dependencies
  const depSkills: string[] = u.dependencies?.skills ?? [];
  const missing = depSkills.filter((s: string) => !knownIds.has(s));
  if (missing.length > 0) {
    blocked.push(`A6 dependencies.skills 引用不存在: ${missing.join(", ")}`);
    recommendations.push("修正 dependencies.skills 引用");
  }
  const depTools: string[] = u.dependencies?.tools ?? [];
  const depMcp: string[] = u.dependencies?.mcp ?? [];
  const dependency_status = [
    `skills=${depSkills.length ? depSkills.join(",") : "none"}`,
    `tools=${depTools.length ? depTools.join(",") : "none"}`,
    `mcp=${depMcp.length ? depMcp.join(",") : "none"}`,
  ].join(" | ");

  // A7 review
  const reviewStatus = u.review?.review_status ?? "unknown";
  if (reviewStatus === "pending") {
    warnings.push("A7 review_status=pending");
    recommendations.push("完成人工 review（review_status→reviewed）");
  } else if (reviewStatus !== "reviewed") {
    warnings.push(`A7 review_status=${reviewStatus}`);
  }

  const adapter_status: Result = blocked.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS";
  return {
    skill_id,
    name: u.name ?? skill_id,
    adapter_status,
    risk_level: risk,
    invocation_mode: invMode,
    context_mode: ctx,
    adapter_mode,
    dependency_status,
    review_status: reviewStatus,
    warnings: [...blocked.map((b) => `${b}（BLOCK）`), ...warnings],
    recommendations,
  };
}

export function validateRegistry(registry: any, baseline: any, registryHash: string): AdapterCheckOutput {
  const skills = registry.user_skills ?? [];
  const knownIds = new Set<string>();
  for (const u of skills) {
    if (u.skill_id) knownIds.add(u.skill_id);
    if (u.name) knownIds.add(u.name);
  }
  const results: SkillAdapterResult[] = skills.map((u: any) => checkSkill(u, knownIds));
  const result: Result = results.some((r) => r.adapter_status === "BLOCK") ? "BLOCK" : results.some((r) => r.adapter_status === "WARN") ? "WARN" : "PASS";
  return {
    tool_version: TOOL_VERSION,
    checked_at: new Date().toISOString(),
    registry_hash: registryHash,
    baseline_hash: baseline?.registry?.sha256 ?? "",
    baseline_synced: registryHash === (baseline?.registry?.sha256 ?? ""),
    result,
    skills: results,
  };
}
