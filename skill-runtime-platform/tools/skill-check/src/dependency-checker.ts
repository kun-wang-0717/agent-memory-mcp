import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import yaml from "js-yaml";
import type { CheckResult, Warning } from "./checker.ts";

export function dependencyCheck(skillPath: string, registryPath?: string): CheckResult {
  const yp = join(skillPath, "skill.yaml");
  if (!existsSync(yp)) {
    return { status: "FAIL", details: "skill.yaml 不存在，无法检查依赖", issues: ["缺少 skill.yaml"], warnings: [] };
  }
  let doc: any;
  try {
    doc = yaml.load(readFileSync(yp, "utf8")) as any;
  } catch {
    return { status: "FAIL", details: "skill.yaml 解析失败", issues: [], warnings: [] };
  }
  const deps = doc?.dependencies ?? {};
  const issues: string[] = [];
  const warnings: Warning[] = [];
  const details: string[] = [];
  const siblings = existsSync(dirname(skillPath)) ? new Set(readdirSync(dirname(skillPath))) : new Set<string>();
  const known = new Set<string>(siblings);
  if (registryPath && existsSync(registryPath)) {
    try {
      const reg: any = yaml.load(readFileSync(registryPath, "utf8"));
      for (const u of reg?.user_skills ?? []) {
        known.add(u.skill_id);
        known.add(u.name);
      }
    } catch {
      /* registry 解析失败不影响主体检查 */
    }
  }
  const skills: string[] = Array.isArray(deps.skills) ? deps.skills : [];
  for (const s of skills) {
    if (!known.has(s)) {
      const msg = `引用 Skill 不存在: ${s}`;
      issues.push(msg);
      warnings.push({
        check: "C4",
        warning_type: "dependency",
        message: msg,
        reason: `dependencies.skills 声明了 ${s}，但同目录与 registry 中均不存在`,
        impact: "部署时引用技能缺失",
        mitigation: "修正依赖声明或先迁移被引用技能",
      });
    }
  }
  if (skills.length) details.push(`skills: ${skills.join(", ")}`);
  if (Array.isArray(deps.tools) && deps.tools.length) details.push(`tools: ${deps.tools.join(", ")}`);
  if (Array.isArray(deps.mcp) && deps.mcp.length) details.push(`mcp: ${deps.mcp.join(", ")}`);
  if (!details.length) details.push("无外部依赖声明");
  return {
    status: issues.length ? "FAIL" : "PASS",
    details: details.join("；") + "（静态检查，不执行依赖）",
    issues,
    warnings,
  };
}
