import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import yaml from "js-yaml";
import type { CheckResult, Warning } from "./checker.ts";

const REQUIRED = [
  "name", "skill_id", "version", "description", "owner", "category", "type", "tier",
  "invocation", "context", "dependencies", "agents", "lifecycle", "refactor", "quality",
];
const ENUMS: Record<string, string[]> = {
  category: ["finance", "media", "research", "engineering", "automation", "general"],
  type: ["knowledge", "workflow", "tool"],
  tier: ["core", "domain", "utility"],
  owner: ["user_created", "third_party", "adapted"],
};

function loadManifest(skillPath: string): { doc?: any; fail?: CheckResult } {
  const p = join(skillPath, "skill.yaml");
  if (!existsSync(p)) {
    return { fail: { status: "FAIL", details: "skill.yaml 不存在", issues: ["缺少 skill.yaml（Manifest 必需）"], warnings: [] } };
  }
  try {
    return { doc: yaml.load(readFileSync(p, "utf8")) as any };
  } catch (e) {
    return { fail: { status: "FAIL", details: "skill.yaml 解析失败", issues: [String(e)], warnings: [] } };
  }
}

export function manifestCheck(skillPath: string): CheckResult {
  const { doc, fail } = loadManifest(skillPath);
  if (fail || doc === undefined) return fail!;
  const issues: string[] = [];
  for (const f of REQUIRED) {
    if (doc[f] === undefined) issues.push(`缺失字段: ${f}`);
  }
  if (doc.version !== undefined && !/^\d+\.\d+\.\d+/.test(String(doc.version))) {
    issues.push(`version 非 SemVer: ${doc.version}`);
  }
  for (const [k, vals] of Object.entries(ENUMS)) {
    if (doc[k] !== undefined && !vals.includes(doc[k])) {
      issues.push(`枚举非法: ${k}=${doc[k]}（合法: ${vals.join("/")}）`);
    }
  }
  if (doc.invocation?.mode !== undefined && !["always", "on_demand", "manual"].includes(doc.invocation.mode)) {
    issues.push(`invocation.mode 非法: ${doc.invocation.mode}`);
  }
  if (doc.context?.strategy !== undefined && !["always_available", "load_on_demand", "manual_only"].includes(doc.context.strategy)) {
    issues.push(`context.strategy 非法: ${doc.context.strategy}`);
  }
  if (doc.context?.context_cost !== undefined && !["small", "medium", "large"].includes(doc.context.context_cost)) {
    issues.push(`context.context_cost 非法: ${doc.context.context_cost}`);
  }
  if (doc.lifecycle?.status !== undefined && !["experimental", "active", "deprecated", "archive_candidate", "archived"].includes(doc.lifecycle.status)) {
    issues.push(`lifecycle.status 非法: ${doc.lifecycle.status}`);
  }
  if (Array.isArray(doc.agents?.supported)) {
    for (const a of doc.agents.supported) {
      if (!["codex", "claude", "generic"].includes(a)) issues.push(`agents.supported 非法: ${a}`);
    }
  }
  return {
    status: issues.length ? "FAIL" : "PASS",
    details: issues.length ? `发现 ${issues.length} 个问题` : "字段完整，类型与枚举合法",
    issues,
    warnings: [] as Warning[],
  };
}

export function invocationCheck(skillPath: string): CheckResult {
  const { doc, fail } = loadManifest(skillPath);
  if (fail || doc === undefined) return fail!;
  const inv = doc.invocation ?? {};
  const ctx = doc.context ?? {};
  const issues: string[] = [];
  if (inv.mode === undefined) issues.push("invocation.mode 缺失");
  else if (!["always", "on_demand", "manual"].includes(inv.mode)) issues.push(`invocation.mode 非法: ${inv.mode}`);
  if (inv.disable_model_invocation === undefined) issues.push("invocation.disable_model_invocation 缺失");
  if (inv.mode === "manual" && inv.disable_model_invocation !== true) {
    issues.push("mode=manual 必须 disable_model_invocation=true");
  }
  if (ctx.strategy === "always_available" && ctx.context_cost === "large") {
    issues.push("context.strategy=always_available 与 context_cost=large 冲突");
  }
  if (inv.disable_model_invocation === true && ctx.strategy === "always_available") {
    issues.push("disable_model_invocation=true 与 context.strategy=always_available 冲突");
  }
  return {
    status: issues.length ? "FAIL" : "PASS",
    details: `mode=${inv.mode}, disable_model_invocation=${inv.disable_model_invocation}, strategy=${ctx.strategy}`,
    issues,
    warnings: [] as Warning[],
  };
}
