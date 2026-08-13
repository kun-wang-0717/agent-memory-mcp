import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import yaml from "js-yaml";
import type { CheckResult, TokenBudget, Warning } from "./checker.ts";

export type TokenMode = "ascii" | "cjk-weighted" | "auto";
export const TOKEN_MODES: TokenMode[] = ["ascii", "cjk-weighted", "auto"];

const TEXT_EXTS = new Set([
  ".md", ".markdown", ".yaml", ".yml", ".json", ".jsonl", ".py", ".js", ".mjs", ".cjs",
  ".ts", ".tsx", ".jsx", ".sh", ".ps1", ".txt", ".toml", ".ini", ".cfg", ".css", ".html", ".csv", ".tsv",
]);
const CJK_RE = /[\u4e00-\u9fff\u3400-\u4dbf]/;
const ALNUM_RE = /[A-Za-z0-9]/;

export interface TextStats {
  chars: number;
  cjk: number;
  alnum: number;
  symbol: number;
}

export function statsOf(text: string): TextStats {
  let chars = 0;
  let cjk = 0;
  let alnum = 0;
  let symbol = 0;
  for (const ch of text) {
    chars++;
    if (CJK_RE.test(ch)) cjk++;
    else if (ALNUM_RE.test(ch)) alnum++;
    else symbol++;
  }
  return { chars, cjk, alnum, symbol };
}

/**
 * Token 估算规则（v1.1）：
 * - ascii：characters / 4（保持 v1 行为）
 * - cjk-weighted：中文字符 × 1.8 + 英文/数字 × 0.25 + 符号 × 0.1
 * - auto：中文字符比例 > 30% 使用 cjk-weighted，否则 ascii
 */
export function estimateTokens(mode: TokenMode, s: TextStats): number {
  if (mode === "cjk-weighted") {
    return Math.round(s.cjk * 1.8 + s.alnum * 0.25 + s.symbol * 0.1);
  }
  return Math.round(s.chars / 4);
}

export function resolveMode(mode: TokenMode, s: TextStats): TokenMode {
  if (mode !== "auto") return mode;
  const ratio = s.chars > 0 ? s.cjk / s.chars : 0;
  return ratio > 0.3 ? "cjk-weighted" : "ascii";
}

export function contextCostOf(tokens: number): "small" | "medium" | "large" {
  if (tokens < 5000) return "small";
  if (tokens <= 15000) return "medium";
  return "large";
}

function collectStats(dir: string): TextStats {
  const acc: TextStats = { chars: 0, cjk: 0, alnum: 0, symbol: 0 };
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (![".git", "node_modules", "__pycache__"].includes(entry.name)) {
        const sub = collectStats(p);
        acc.chars += sub.chars;
        acc.cjk += sub.cjk;
        acc.alnum += sub.alnum;
        acc.symbol += sub.symbol;
      }
    } else if (entry.isFile() && TEXT_EXTS.has(entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase())) {
      const s = statsOf(readFileSync(p, "utf8"));
      acc.chars += s.chars;
      acc.cjk += s.cjk;
      acc.alnum += s.alnum;
      acc.symbol += s.symbol;
    }
  }
  return acc;
}

export function tokenCheck(skillPath: string, mode: TokenMode = "ascii"): { result: CheckResult; budget: TokenBudget } {
  const sk = join(skillPath, "SKILL.md");
  const skBytes = existsSync(sk) ? statSync(sk).size : 0;
  const skKb = skBytes / 1024;
  const issues: string[] = [];
  const warnings: Warning[] = [];
  let status: CheckResult["status"] = "PASS";
  if (skBytes > 16384) {
    status = "FAIL";
    issues.push(`SKILL.md ${skKb.toFixed(1)}KB（>16KB 硬上限）`);
    warnings.push({
      check: "C5",
      warning_type: "structure",
      message: "SKILL.md 超过 16KB 硬上限",
      reason: `SKILL.md 为 ${skKb.toFixed(1)}KB`,
      impact: "超出 Quality Gate 硬上限，阻止发布",
      mitigation: "将固定知识拆分到 references/，SKILL.md 只保留执行规则",
    });
  } else if (skBytes > 8192) {
    status = "WARN";
    issues.push(`SKILL.md ${skKb.toFixed(1)}KB（8-16KB，建议瘦身）`);
    warnings.push({
      check: "C5",
      warning_type: "structure",
      message: "SKILL.md 偏大",
      reason: `SKILL.md 为 ${skKb.toFixed(1)}KB（8-16KB）`,
      impact: "默认加载会消耗更多上下文",
      mitigation: "把固定知识拆分到 references/ 后瘦身",
    });
  }

  const stats = collectStats(skillPath);
  const method = resolveMode(mode, stats);
  const estimated = estimateTokens(method, stats);
  const cost = contextCostOf(estimated);

  let strategy = "unknown";
  let declared = 0;
  let defaultCost = 0;
  const yp = join(skillPath, "skill.yaml");
  if (existsSync(yp)) {
    try {
      const doc: any = yaml.load(readFileSync(yp, "utf8"));
      strategy = doc?.context?.strategy ?? "unknown";
      declared = Number(doc?.context?.estimated_tokens ?? 0);
      defaultCost = Number(doc?.context?.token_budget?.default_context_cost ?? 0);
    } catch {
      /* 忽略解析错误，C2 已处理 */
    }
  }
  if (declared > 0 && Math.abs(declared - estimated) / declared > 0.2) {
    const drift = `estimated_tokens 漂移: 声明=${declared}, 实测≈${estimated}（${method}）`;
    issues.push(drift);
    warnings.push({
      check: "C5",
      warning_type: "configuration",
      message: "estimated_tokens 声明与实测不一致",
      reason: drift,
      impact: "Registry/Adapter 读取的预算口径不可信",
      mitigation: "统一 token 估算口径（--token-mode）并同步 skill.yaml 声明值",
    });
  }
  if (strategy === "always_available" && defaultCost === 0) {
    issues.push("context.strategy=always_available 但 default_context_cost=0");
    warnings.push({
      check: "C5",
      warning_type: "configuration",
      message: "always_available 缺少默认上下文预算",
      reason: "strategy=always_available 但 default_context_cost=0",
      impact: "上下文占用不可控",
      mitigation: "设置 default_context_cost = estimated_tokens",
    });
  }
  if (strategy !== "always_available" && defaultCost > 0) {
    issues.push(`非 always_available 但 default_context_cost=${defaultCost}`);
    warnings.push({
      check: "C5",
      warning_type: "configuration",
      message: "default_context_cost 与加载策略不一致",
      reason: `strategy=${strategy} 但 default_context_cost=${defaultCost}`,
      impact: "预算语义矛盾",
      mitigation: "非 always_available 时 default_context_cost 应设为 0",
    });
  }
  if (estimated > 15000) {
    const msg = `large token budget（≈${estimated.toLocaleString()}）`;
    issues.push(msg + "，建议拆分 references");
    warnings.push({
      check: "C5",
      warning_type: "token",
      message: "Skill total token large",
      reason: `estimated_tokens≈${estimated.toLocaleString()}（>15,000）`,
      impact: "若默认加载将显著占用上下文窗口",
      mitigation: "manual_only 禁止默认加载；拆分 references；default_context_cost=0",
    });
  }
  if (issues.length && status === "PASS") status = "WARN";

  const budget: TokenBudget = {
    estimation_method: method,
    estimated_tokens: estimated,
    context_cost: cost,
    sk_md_bytes: skBytes,
    sk_md_kb: Math.round(skKb * 10) / 10,
    context_strategy: strategy,
    default_context_cost: defaultCost,
  };
  return {
    result: {
      status,
      details: `SKILL.md ${skKb.toFixed(1)}KB；估算 tokens≈${estimated.toLocaleString()}（${method}）`,
      issues,
      warnings,
    },
    budget,
  };
}
