export interface MappedWarnings {
  type: string;
  message: string;
  impact: string;
  mitigation: string;
}

export interface MappedFields {
  manifest: { status: string | undefined; version: string };
  quality_gate: {
    status: string;
    risk_level: string;
    checked_by: string;
    checked_at: string;
    checks: Record<string, { status: string }>;
    warnings: MappedWarnings[];
    recommendations: { priority: string; action: string }[];
  };
  token_budget: {
    estimated_tokens: number;
    estimation_method: string;
    default_context_cost: number;
    context_mode: string;
  };
}

/**
 * 将 skill-check CLI v1.1 JSON 映射为 Registry v1.2 治理字段（REGISTRY_UPDATE_SPEC_v1）。
 * 只映射自动字段；人工字段不在此处产生。
 */
export function mapCheckToRegistry(check: any): MappedFields {
  const result: string = check.result ?? "FAIL";
  const status = ["PASS", "WARN"].includes(result) ? "validated" : undefined;
  const checks: Record<string, { status: string }> = {};
  for (const key of ["C1", "C2", "C3", "C4", "C5", "C6"]) {
    checks[key] = { status: check.checks?.[key]?.status ?? "UNKNOWN" };
  }
  const warnings: MappedWarnings[] = (check.warnings ?? []).map((w: any) => ({
    type: w.warning_type ?? "structure",
    message: w.message ?? "",
    impact: w.impact ?? "",
    mitigation: w.mitigation ?? "",
  }));
  const recommendations: { priority: string; action: string }[] = (check.recommendations ?? []).map((r: any) => ({
    priority: r.priority ?? "P2",
    action: r.action ?? "",
  }));
  const tb = check.token_budget ?? {};
  return {
    manifest: { status, version: "v1" },
    quality_gate: {
      status: result,
      risk_level: check.risk_level ?? "LOW",
      checked_by: `skill-check-cli-v${check.tool_version ?? "unknown"}`,
      checked_at: check.checked_at ?? new Date().toISOString(),
      checks,
      warnings,
      recommendations,
    },
    token_budget: {
      estimated_tokens: Number(tb.estimated_tokens ?? 0),
      estimation_method: tb.estimation_method ?? "ascii",
      default_context_cost: Number(tb.default_context_cost ?? 0),
      context_mode: tb.context_strategy ?? "unknown",
    },
  };
}
