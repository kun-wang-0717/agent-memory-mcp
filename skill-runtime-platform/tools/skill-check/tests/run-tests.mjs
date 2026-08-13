import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const outDir = join(toolDir, "tests", "output");
mkdirSync(outDir, { recursive: true });

const TEXT_EXTS = new Set([".md", ".yaml", ".yml", ".json", ".py", ".txt", ".toml", ".sh", ".csv", ".html"]);

function collectText(dir) {
  let chars = 0, cjk = 0, alnum = 0, symbol = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (![".git", "node_modules"].includes(entry.name)) {
        const s = collectText(p);
        chars += s.chars; cjk += s.cjk; alnum += s.alnum; symbol += s.symbol;
      }
    } else if (entry.isFile()) {
      const ext = entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase();
      if (TEXT_EXTS.has(ext)) {
        const text = readFileSync(p, "utf8");
        chars += text.length;
        for (const ch of text) {
          if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(ch)) cjk++;
          else if (/[A-Za-z0-9]/.test(ch)) alnum++;
          else symbol++;
        }
      }
    }
  }
  return { chars, cjk, alnum, symbol };
}

function runCli(args) {
  let stdout = "";
  let code = -1;
  try {
    stdout = execFileSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    code = 0;
  } catch (e) {
    stdout = String(e.stdout ?? "");
    code = e.status ?? 2;
  }
  const start = stdout.indexOf("{");
  const parsed = start >= 0 ? JSON.parse(stdout.slice(start)) : null;
  return { stdout, code, parsed };
}

const cases = [];

// ---- 原有用例（v1 兼容） ----
cases.push({
  id: "test-valid-skill",
  label: "financial-data-validation（已迁移 Manifest 的规范类技能）",
  run: () => runCli(["C:/Users/Admin/.codex/skills/financial-data-validation", "--json", "--no-report"]),
  assert: (r) => {
    if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
    if (r.parsed.result !== "WARN") return `期望 WARN，实际 ${r.parsed.result}`;
    if (!["LOW", "MEDIUM", "HIGH"].includes(r.parsed.risk_level)) return "risk_level 非法";
    return null;
  },
});
cases.push({
  id: "test-large-skill",
  label: "etf-trading-analyst（大 token 技能）",
  run: () => runCli(["C:/Users/Admin/.codex/skills/etf-trading-analyst", "--json", "--no-report"]),
  assert: (r) => {
    if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
    if (r.parsed.result !== "WARN") return `期望 WARN，实际 ${r.parsed.result}`;
    return null;
  },
});
cases.push({
  id: "test-fail-missing-manifest",
  label: "模拟缺 skill.yaml（夹具目录）",
  run: () => runCli([join(toolDir, "tests", "examples", "test-fail-missing-manifest"), "--json", "--no-report"]),
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (r.parsed.result !== "FAIL") return `期望 FAIL，实际 ${r.parsed.result}`;
    if (r.parsed.risk_level !== "HIGH") return `期望 risk_level HIGH，实际 ${r.parsed.risk_level}`;
    return null;
  },
});

// ---- v1.1 新用例 ----
const asciiFixture = join(toolDir, "tests", "examples", "test-token-ascii");
const cjkFixture = join(toolDir, "tests", "examples", "test-token-cjk");

cases.push({
  id: "test-token-ascii",
  label: "ascii token 模式（characters/4）",
  run: () => runCli([asciiFixture, "--json", "--no-report", "--token-mode", "ascii"]),
  assert: (r) => {
    const s = collectText(asciiFixture);
    const expected = Math.round(s.chars / 4);
    if (r.parsed.token_budget.estimation_method !== "ascii") return "estimation_method 应为 ascii";
    if (r.parsed.token_budget.estimated_tokens !== expected) {
      return `expected ${expected}, actual ${r.parsed.token_budget.estimated_tokens}`;
    }
    return null;
  },
});
cases.push({
  id: "test-token-cjk",
  label: "cjk-weighted token 模式（中文 1.8 / 字母数字 0.25 / 符号 0.1）",
  run: () => runCli([cjkFixture, "--json", "--no-report", "--token-mode", "cjk-weighted"]),
  assert: (r) => {
    const s = collectText(cjkFixture);
    const expected = Math.round(s.cjk * 1.8 + s.alnum * 0.25 + s.symbol * 0.1);
    if (r.parsed.token_budget.estimation_method !== "cjk-weighted") return "estimation_method 应为 cjk-weighted";
    if (r.parsed.token_budget.estimated_tokens !== expected) {
      return `expected ${expected}, actual ${r.parsed.token_budget.estimated_tokens}`;
    }
    return null;
  },
});
cases.push({
  id: "test-token-auto",
  label: "auto 模式自动选择（中文>30% → cjk-weighted；纯英文 → ascii）",
  run: () => {
    const cjk = runCli([cjkFixture, "--json", "--no-report", "--token-mode", "auto"]);
    const ascii = runCli([asciiFixture, "--json", "--no-report", "--token-mode", "auto"]);
    return { code: 0, parsed: { cjk, ascii } };
  },
  assert: (r) => {
    if (r.parsed.cjk.parsed.token_budget.estimation_method !== "cjk-weighted") return "中文夹具 auto 应选择 cjk-weighted";
    if (r.parsed.ascii.parsed.token_budget.estimation_method !== "ascii") return "英文夹具 auto 应选择 ascii";
    return null;
  },
});
cases.push({
  id: "test-warning-mitigation",
  label: "WARN 结构含原因/影响/缓解措施（etf-trading-analyst, cjk-weighted）",
  run: () => runCli(["C:/Users/Admin/.codex/skills/etf-trading-analyst", "--json", "--no-report", "--token-mode", "cjk-weighted"]),
  assert: (r) => {
    if (r.parsed.warnings.length === 0) return "warnings 为空";
    for (const w of r.parsed.warnings) {
      for (const k of ["warning_type", "message", "reason", "impact", "mitigation"]) {
        if (typeof w[k] !== "string" || w[k].length === 0) return `warning.${k} 缺失`;
      }
    }
    const tokenWarn = r.parsed.warnings.find((w) => w.warning_type === "token");
    if (!tokenWarn) return "缺少 token 类型 warning";
    return null;
  },
});
cases.push({
  id: "test-json-schema",
  label: "JSON v1.1 Schema 完整性（financial-data-validation）",
  run: () => runCli(["C:/Users/Admin/.codex/skills/financial-data-validation", "--json", "--no-report"]),
  assert: (r) => {
    const required = ["skill_id", "path", "checked_at", "tool_version", "result", "risk_level", "checks", "token_budget", "warnings", "recommendations"];
    for (const k of required) {
      if (!(k in r.parsed)) return `缺少顶层字段 ${k}`;
    }
    if (!r.parsed.tool_version.startsWith("1.1")) return `tool_version 应为 1.1.x，实际 ${r.parsed.tool_version}`;
    if (!("estimation_method" in r.parsed.token_budget && "context_cost" in r.parsed.token_budget)) {
      return "token_budget 缺少 estimation_method/context_cost";
    }
    for (const key of ["C1", "C2", "C3", "C4", "C5", "C6"]) {
      if (!(key in r.parsed.checks)) return `checks 缺少 ${key}`;
    }
    return null;
  },
});

const results = [];
for (const c of cases) {
  const r = c.run();
  const err = c.assert(r);
  const pass = err === null;
  results.push({
    id: c.id,
    label: c.label,
    exit: r.code,
    result: r.parsed?.result ?? (r.parsed?.cjk?.parsed?.result ?? "n/a"),
    risk: r.parsed?.risk_level ?? (r.parsed?.cjk?.parsed?.risk_level ?? "n/a"),
    pass,
    error: err,
  });
  if (r.parsed && !r.parsed.cjk) {
    const dir = join(outDir, c.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "result.json"), JSON.stringify(r.parsed, null, 2));
  }
}

const allPass = results.every((r) => r.pass);
console.log("=== skill-check v1.1 tests ===");
for (const r of results) {
  console.log(`${r.pass ? "PASS" : "FAIL"} ${r.id}: ${r.error ?? `exit=${r.exit} result=${r.result} risk=${r.risk}`}`);
}
writeFileSync(join(outDir, "test-results-v1.1.json"), JSON.stringify(results, null, 2));
process.exit(allPass ? 0 : 1);
