import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CheckResult, Warning } from "./checker.ts";

const REQUIRED_FILES = ["SKILL.md", "skill.yaml", "README.md"];
const OPTIONAL_DIRS = ["references", "templates", "scripts", "tests"];
const REF_PATH = /(?:references|templates|scripts|checklists|examples|prompts|agents)\/[\w.\-/]+/g;
const MD_LINK = /\]\(([^)#\s]+)\)/g;
const BT_LINK = /`((?:references|templates|scripts|checklists|examples|prompts|agents)\/[\w.\-/]+)`/g;

export function structureCheck(skillPath: string): CheckResult {
  const issues: string[] = [];
  const warnings: Warning[] = [];
  const details: string[] = [];
  for (const f of REQUIRED_FILES) {
    if (!existsSync(join(skillPath, f))) {
      if (f === "SKILL.md") {
        issues.push("缺少 SKILL.md（必须）");
        warnings.push({
          check: "C1",
          warning_type: "structure",
          message: "缺少 SKILL.md",
          reason: "技能根目录不存在 SKILL.md",
          impact: "技能无法被 Agent 发现与执行",
          mitigation: "按 Manifest v1 结构创建 SKILL.md",
        });
      } else if (f === "skill.yaml") {
        issues.push("缺少 skill.yaml（Manifest 必需）");
        warnings.push({
          check: "C1",
          warning_type: "structure",
          message: "缺少 skill.yaml",
          reason: "技能根目录不存在 skill.yaml",
          impact: "无法通过 C2 Manifest 校验",
          mitigation: "按 Manifest v1 模板生成 skill.yaml",
        });
      } else {
        issues.push("缺少 README.md（建议补充）");
        warnings.push({
          check: "C1",
          warning_type: "structure",
          message: "缺少 README.md",
          reason: "技能根目录不存在 README.md",
          impact: "人工维护信息缺失",
          mitigation: "补充 README.md（用途/输入/输出/依赖/限制）",
        });
      }
    }
  }
  for (const d of OPTIONAL_DIRS) {
    if (!existsSync(join(skillPath, d))) {
      details.push(`目录 ${d}/ 缺失（建议）`);
      warnings.push({
        check: "C1",
        warning_type: "structure",
        message: `目录 ${d}/ 缺失`,
        reason: `技能目录不包含 ${d}/`,
        impact: "对应能力（知识/模板/脚本/测试）不可用",
        mitigation: `按需创建 ${d}/ 目录`,
      });
    }
  }
  const status: CheckResult["status"] = issues.some((i) => i.includes("SKILL.md") || i.includes("skill.yaml"))
    ? "FAIL"
    : issues.length
      ? "WARN"
      : "PASS";
  return { status, details: [...details, ...issues].join("；") || "标准结构完整", issues, warnings };
}

export function referenceCheck(skillPath: string): CheckResult {
  const sk = join(skillPath, "SKILL.md");
  if (!existsSync(sk)) {
    return {
      status: "FAIL",
      details: "SKILL.md 不存在，无法检查引用",
      issues: ["缺少 SKILL.md"],
      warnings: [{
        check: "C6",
        warning_type: "structure",
        message: "无法检查引用",
        reason: "SKILL.md 不存在",
        impact: "引用完整性未知",
        mitigation: "先补齐 SKILL.md",
      }],
    };
  }
  const md = readFileSync(sk, "utf8");
  const refs = new Set<string>();
  const skipMatch = (m: RegExpExecArray): boolean => {
    if (m.index > 0 && /[A-Za-z0-9_\-./~]/.test(md[m.index - 1])) return true;
    const p = m[1] ?? m[0];
    if (p.startsWith("~") || p.startsWith("/") || p.startsWith("\\")) return true;
    if (/^[A-Za-z]:[\\/]/.test(p)) return true;
    if (p.includes("..") || p.startsWith(".github/") || p.startsWith(".codex/") || p.startsWith(".claude/")) return true;
    return false;
  };
  for (const m of md.matchAll(MD_LINK)) {
    const p = m[1].split("#")[0];
    if (p && !/^(https?:|mailto:)/.test(p) && !skipMatch(m)) refs.add(p);
  }
  for (const m of md.matchAll(BT_LINK)) {
    if (!skipMatch(m)) refs.add(m[1]);
  }
  for (const m of md.matchAll(REF_PATH)) {
    if (!skipMatch(m)) refs.add(m[0]);
  }
  const missing: string[] = [];
  for (const r of refs) {
    const full = resolve(skillPath, r);
    if (!full.startsWith(resolve(skillPath))) continue; // 越界引用不检查
    if (!existsSync(full)) missing.push(r);
  }
  const empty: string[] = [];
  const warnings: Warning[] = [];
  for (const d of OPTIONAL_DIRS) {
    const dp = join(skillPath, d);
    if (existsSync(dp) && statSync(dp).isDirectory() && readdirSync(dp).length === 0) empty.push(d);
  }
  for (const m of missing) {
    warnings.push({
      check: "C6",
      warning_type: "structure",
      message: `引用不存在: ${m}`,
      reason: `SKILL.md 引用了 ${m}，但文件不存在`,
      impact: "执行流程会引用失败",
      mitigation: "创建缺失文件或修正引用路径",
    });
  }
  for (const e of empty) {
    warnings.push({
      check: "C6",
      warning_type: "structure",
      message: `空目录: ${e}/`,
      reason: `目录 ${e}/ 存在但为空`,
      impact: "对应能力不可用",
      mitigation: "填充内容或删除空目录",
    });
  }
  const issues = [...missing.map((m) => `引用不存在: ${m}`), ...empty.map((e) => `空目录: ${e}`)];
  const status: CheckResult["status"] = missing.length ? "FAIL" : empty.length ? "WARN" : "PASS";
  return {
    status,
    details: `SKILL.md 中发现 ${refs.size} 个引用路径` + (issues.length ? `；issues: ${issues.join("；")}` : "，全部存在"),
    issues,
    warnings,
  };
}
