import type { SkillCheckOutput } from "./checker.ts";

const LABELS: Record<string, string> = {
  C1: "C1 Structure",
  C2: "C2 Manifest",
  C3: "C3 Invocation",
  C4: "C4 Dependencies",
  C5: "C5 Size/Token",
  C6: "C6 References",
};

export function toMarkdown(o: SkillCheckOutput): string {
  const L: string[] = [];
  L.push("# Skill Check Report\n");
  L.push("## Metadata");
  L.push(`- skill_id: ${o.skill_id}`);
  L.push(`- path: ${o.path}`);
  L.push(`- checked_at: ${o.checked_at}`);
  L.push(`- tool_version: ${o.tool_version}\n`);
  L.push("## Summary");
  L.push(`Result: ${o.result}`);
  L.push(`Risk Level: ${o.risk_level}\n`);
  for (const key of ["C1", "C2", "C3", "C4", "C5", "C6"]) {
    const c = o.checks[key];
    L.push(`## ${LABELS[key]}`);
    L.push(`- status: ${c.status}`);
    L.push(`- details: ${c.details}`);
    L.push(`- issues: ${c.issues.length ? c.issues.join("；") : "无"}`);
    L.push("");
  }
  L.push("## Risk Assessment");
  L.push(`risk_level: ${o.risk_level}`);
  if (o.risk_level === "HIGH") L.push("- 存在 FAIL 或 SKILL.md > 16KB，禁止发布");
  else if (o.risk_level === "MEDIUM") L.push("- large token 或外部依赖缺失，需在部署前处理");
  else L.push("- 仅结构性 WARN，风险可控");
  L.push("");
  L.push("## Token Estimation");
  L.push(`method: ${o.token_budget.estimation_method}`);
  L.push(`estimated_tokens: ${o.token_budget.estimated_tokens.toLocaleString()}`);
  L.push(`context_cost: ${o.token_budget.context_cost}`);
  L.push("");
  L.push("## Warnings");
  if (o.warnings.length === 0) {
    L.push("无");
  } else {
    for (const w of o.warnings) {
      L.push(`### ${w.check} [${w.warning_type}] ${w.message}`);
      L.push(`- 原因: ${w.reason}`);
      L.push(`- 影响: ${w.impact}`);
      L.push(`- 缓解措施: ${w.mitigation}`);
    }
  }
  L.push("");
  L.push("## Token Budget");
  L.push(`- estimation_method: ${o.token_budget.estimation_method}`);
  L.push(`- estimated_tokens: ${o.token_budget.estimated_tokens.toLocaleString()}`);
  L.push(`- context_cost: ${o.token_budget.context_cost}`);
  L.push(`- SKILL.md size: ${o.token_budget.sk_md_kb} KB`);
  L.push(`- context_strategy: ${o.token_budget.context_strategy}`);
  L.push(`- default_context_cost: ${o.token_budget.default_context_cost}\n`);
  L.push("## Recommendations");
  const order = { P0: 0, P1: 1, P2: 2 };
  const recs = [...o.recommendations].sort((a, b) => order[a.priority] - order[b.priority]);
  for (const r of recs) L.push(`- [${r.priority}] ${r.action}`);
  return L.join("\n");
}

export function toJson(o: SkillCheckOutput): string {
  return JSON.stringify(
    {
      skill_id: o.skill_id,
      path: o.path,
      checked_at: o.checked_at,
      tool_version: o.tool_version,
      result: o.result,
      risk_level: o.risk_level,
      checks: o.checks,
      token_budget: o.token_budget,
      warnings: o.warnings,
      recommendations: o.recommendations,
    },
    null,
    2,
  );
}
