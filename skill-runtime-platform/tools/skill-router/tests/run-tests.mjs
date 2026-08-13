import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const outDir = join(toolDir, "tests", "output");
mkdirSync(outDir, { recursive: true });

const real = {
  registry: "C:/Users/Admin/Projects/user-skills/registry.yaml",
  workflows: "C:/Users/Admin/Projects/user-skills/workflow-registry.yaml",
  map: "C:/Users/Admin/Projects/user-skills/mappings/skill-agent-map.yaml",
  rules: "C:/Users/Admin/Projects/user-skills/router-rules.yaml",
  runtime: "C:/Users/Admin/Projects/user-skills/runtime",
  adapters: "C:/Users/Admin/Projects/user-skills/adapters",
};

function run(args, cwd = outDir) {
  let stdout = "";
  let code = -1;
  try {
    stdout = execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd });
    code = 0;
  } catch (e) {
    stdout = String(e.stdout ?? "");
    code = e.status ?? 2;
  }
  return { code, stdout };
}

function resolveJson(query) {
  const r = run(["resolve", "--query", query, "--registry", real.registry, "--workflows", real.workflows, "--map", real.map, "--rules", real.rules, "--json"]);
  return { r, json: JSON.parse(r.stdout) };
}

const cases = [];

cases.push({
  id: "test-resolve-after-market",
  run: () => resolveJson("执行盘后复盘"),
  assert: (r) => {
    if (r.r.code !== 0) return `期望退出码 0，实际 ${r.r.code}: ${r.r.stdout}`;
    if (r.json.workflow !== "futures-after-market-review") return `期望 futures-after-market-review，实际 ${r.json.workflow}`;
    if (r.json.primary_skill !== "futures-market-analysis") return `primary 应为 futures-market-analysis，实际 ${r.json.primary_skill}`;
    if (r.json.agent_type !== "research-agent") return "agent_type 应为 research-agent";
    if (r.json.confidence < 0.9) return `confidence 应 >=0.9，实际 ${r.json.confidence}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-etf",
  run: () => resolveJson("分析ETF市场机会"),
  assert: (r) => {
    if (r.json.workflow !== "etf-analysis") return `期望 etf-analysis，实际 ${r.json.workflow}`;
    if (r.json.primary_skill !== "etf-trading-analyst") return `primary 应为 etf-trading-analyst，实际 ${r.json.primary_skill}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-video",
  run: () => resolveJson("制作中文教学视频"),
  assert: (r) => {
    if (r.json.workflow !== "chinese-video-production") return `期望 chinese-video-production，实际 ${r.json.workflow}`;
    if (r.json.agent_type !== "media-agent") return "agent_type 应为 media-agent";
    if (r.json.primary_skill !== "smart-subtitle-processor") return `primary 应为 smart-subtitle-processor，实际 ${r.json.primary_skill}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-commodity",
  run: () => resolveJson("商品多空博弈分析"),
  assert: (r) => {
    if (r.json.workflow !== "commodity-research") return `期望 commodity-research，实际 ${r.json.workflow}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-single-skill-map",
  run: () => resolveJson("用final-video-checker检查视频"),
  assert: (r) => {
    if (r.json.match_level !== "map") return `期望 map 匹配，实际 ${r.json.match_level}`;
    if (r.json.primary_skill !== "final-video-checker") return `期望 final-video-checker，实际 ${r.json.primary_skill}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-fallback",
  run: () => resolveJson("帮我写一首诗"),
  assert: (r) => {
    if (!r.json.fallback) return "期望 fallback=true";
    if (r.json.workflow !== null) return "fallback 时 workflow 应为 null";
    if (r.r.code !== 1) return `期望退出码 1，实际 ${r.r.code}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-empty-query",
  run: () => {
    const r = run(["resolve", "--query", "   ", "--registry", real.registry, "--workflows", real.workflows, "--map", real.map, "--rules", real.rules, "--json"]);
    let json = null;
    try {
      json = JSON.parse(r.stdout);
    } catch {
      json = null;
    }
    return { r, json };
  },
  assert: (r) => {
    if (r.r.code !== 2) return `期望退出码 2，实际 ${r.r.code}`;
    if (!r.json || r.json.match_level !== "error") return "期望 match_level=error";
    return null;
  },
});

cases.push({
  id: "test-resolve-json-fields",
  run: () => resolveJson("执行盘后复盘"),
  assert: (r) => {
    const required = ["intent", "workflow", "agent_type", "primary_skill", "required_skills", "confidence", "reason", "fallback", "match_level", "candidates"];
    for (const k of required) {
      if (!(k in r.json)) return `缺少字段 ${k}`;
    }
    if (!Array.isArray(r.json.required_skills) || r.json.required_skills.length !== 4) return "required_skills 应为 4 个";
    return null;
  },
});

cases.push({
  id: "test-required-skills-etf",
  run: () => resolveJson("分析ETF市场机会"),
  assert: (r) => {
    const expected = ["etf-trading-analyst", "financial-data-validation", "financial-report-writing"];
    if (JSON.stringify(r.json.required_skills) !== JSON.stringify(expected)) {
      return `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(r.json.required_skills)}`;
    }
    return null;
  },
});

cases.push({
  id: "test-plan-after-market",
  run: () => {
    const runs = join(outDir, "runs-1");
    rmSync(runs, { recursive: true, force: true });
    const r = run(["plan", "--query", "执行盘后复盘", "--registry", real.registry, "--workflows", real.workflows, "--map", real.map, "--rules", real.rules,
      "--runtime", real.runtime, "--adapters", real.adapters, "--runs", runs, "--json"]);
    const json = JSON.parse(r.stdout);
    return { r, json, runs };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `期望退出码 0，实际 ${r.r.code}: ${r.r.stdout}`;
    if (r.json.workflow_id !== "futures-after-market-review") return "workflow_id 错误";
    if (r.json.skills_loaded.length !== 4) return "应加载 4 个技能";
    if (!r.json.skills_loaded.every((s) => s.load_status === "LOADED")) return "应全部 LOADED";
    if (!r.json.skills_loaded.every((s) => s.adapter_used.includes(".yaml"))) return "adapter_used 缺失";
    const files = readdirSync(r.runs);
    if (!files.some((f) => f.includes("futures-after-market-review"))) return "未生成 workflow-runs manifest";
    return null;
  },
});

cases.push({
  id: "test-plan-etf",
  run: () => {
    const runs = join(outDir, "runs-2");
    rmSync(runs, { recursive: true, force: true });
    const r = run(["plan", "--query", "分析ETF市场机会", "--registry", real.registry, "--workflows", real.workflows, "--map", real.map, "--rules", real.rules,
      "--runtime", real.runtime, "--adapters", real.adapters, "--runs", runs, "--json"]);
    const json = JSON.parse(r.stdout);
    return { r, json, runs };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `期望退出码 0，实际 ${r.r.code}`;
    if (r.json.workflow_id !== "etf-analysis") return "workflow_id 错误";
    if (r.json.result !== "PASS") return "result 应为 PASS";
    return null;
  },
});

cases.push({
  id: "test-plan-video",
  run: () => {
    const runs = join(outDir, "runs-3");
    rmSync(runs, { recursive: true, force: true });
    const r = run(["plan", "--query", "制作中文教学视频", "--registry", real.registry, "--workflows", real.workflows, "--map", real.map, "--rules", real.rules,
      "--runtime", real.runtime, "--adapters", real.adapters, "--runs", runs, "--json"]);
    const json = JSON.parse(r.stdout);
    return { r, json };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `期望退出码 0，实际 ${r.r.code}`;
    if (r.json.workflow_id !== "chinese-video-production") return "workflow_id 错误";
    if (r.json.skills_loaded.length !== 2) return "应加载 2 个技能";
    return null;
  },
});

cases.push({
  id: "test-plan-fallback-block",
  run: () => {
    const runs = join(outDir, "runs-4");
    rmSync(runs, { recursive: true, force: true });
    const r = run(["plan", "--query", "帮我写一首诗", "--registry", real.registry, "--workflows", real.workflows, "--map", real.map, "--rules", real.rules,
      "--runtime", real.runtime, "--adapters", real.adapters, "--runs", runs, "--json"]);
    let json = null;
    try {
      json = JSON.parse(r.stdout);
    } catch {
      json = null;
    }
    return { r, json };
  },
  assert: (r) => {
    if (r.r.code !== 2) return `期望退出码 2，实际 ${r.r.code}`;
    if (!r.json || r.json.result !== "BLOCK") return "fallback plan 应为 BLOCK";
    return null;
  },
});

for (const [q, skill] of [["分析期货", "futures-market-analysis"], ["商品机会", "futures-market-analysis"], ["趋势判断", "futures-market-analysis"], ["基金配置", "etf-trading-analyst"]]) {
  cases.push({
    id: `test-skill-trigger-${q}`,
    run: () => resolveJson(q),
    assert: (r) => {
      if (r.json.match_level !== "skill_trigger") return `期望 skill_trigger，实际 ${r.json.match_level}`;
      if (r.json.primary_skill !== skill) return `期望 ${skill}，实际 ${r.json.primary_skill}`;
      if (r.json.fallback) return "不应 fallback";
      return null;
    },
  });
}

cases.push({
  id: "test-skill-trigger-ETF机会",
  run: () => resolveJson("ETF机会"),
  assert: (r) => {
    // "ETF机会" 现升级命中 etf-analysis workflow（首步 etf-trading-analyst），语义一致
    if (r.json.workflow !== "etf-analysis") return `期望 workflow etf-analysis，实际 ${r.json.workflow}`;
    if (r.json.primary_skill !== "etf-trading-analyst") return `primary 应为 etf-trading-analyst，实际 ${r.json.primary_skill}`;
    return null;
  },
});

for (const q of ["创建一个ETF资金流分析Skill", "新增能力", "开发插件能力"]) {
  cases.push({
    id: `test-create-skill-${q}`,
    run: () => resolveJson(q),
    assert: (r) => {
      if (r.json.workflow !== "skill-creator-validator") return `期望 workflow skill-creator-validator，实际 ${r.json.workflow}`;
      if (r.json.primary_skill !== "skill-creator-validator") return `primary 应为 skill-creator-validator，实际 ${r.json.primary_skill}`;
      if (r.json.agent_type !== "utility-agent") return `agent_type 应为 utility-agent，实际 ${r.json.agent_type}`;
      if (r.json.fallback) return "不应 fallback";
      return null;
    },
  });
}

cases.push({
  id: "test-resolve-deploy-intent",
  run: () => resolveJson("批准并部署ETF资金流分析Skill"),
  assert: (r) => {
    if (r.json.workflow !== "skill-deploy") return `期望 workflow skill-deploy，实际 ${r.json.workflow}`;
    if (r.json.match_level !== "workflow") return `期望 workflow 匹配，实际 ${r.json.match_level}`;
    if (r.json.fallback) return "不应 fallback";
    return null;
  },
});

cases.push({
  id: "test-resolve-migrate-intent",
  run: () => resolveJson("迁移平台到新机器"),
  assert: (r) => {
    if (r.json.workflow !== "skill-platform-migrator") return `期望 workflow skill-platform-migrator，实际 ${r.json.workflow}`;
    if (r.json.match_level !== "workflow") return `期望 workflow 匹配，实际 ${r.json.match_level}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-dev-skill-intent",
  run: () => resolveJson("帮我开发一个VeighNa策略技能"),
  assert: (r) => {
    if (r.json.workflow !== "skill-creator-validator") return `期望 workflow skill-creator-validator，实际 ${r.json.workflow}`;
    if (r.json.match_level !== "workflow") return `期望 workflow 匹配，实际 ${r.json.match_level}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-platform-skill-intent",
  run: () => resolveJson("创建平台技能期货周复盘"),
  assert: (r) => {
    if (r.json.workflow !== "skill-creator-validator") return `期望 workflow skill-creator-validator，实际 ${r.json.workflow}`;
    if (r.json.match_level !== "workflow") return `期望 workflow 匹配，实际 ${r.json.match_level}`;
    if (r.json.confidence < 0.9) return `confidence 应 >=0.9，实际 ${r.json.confidence}`;
    return null;
  },
});

cases.push({
  id: "test-resolve-approve-intent",
  run: () => resolveJson("批准创建平台技能期货周复盘"),
  assert: (r) => {
    if (r.json.workflow !== "skill-deploy") return `期望 workflow skill-deploy，实际 ${r.json.workflow}`;
    if (r.json.match_level !== "workflow") return `期望 workflow 匹配，实际 ${r.json.match_level}`;
    return null;
  },
});

for (const [q, skill] of [
  ["期货周复盘", "weekly-futures-review"],
  ["生成交易计划", "trade-plan-generator"],
  ["审核交易计划", "trade-plan-validator"],
  ["CTA策略开发", "veighna-strategy-dev"],
]) {
  cases.push({
    id: `test-route-${skill}`,
    run: () => resolveJson(q),
    assert: (r) => {
      if (r.json.workflow === "futures-after-market-review") return `"${q}" 不应误路由到盘后复盘`;
      if (r.json.primary_skill !== skill && !(r.json.required_skills ?? []).includes(skill)) {
        return `"${q}" 期望路由到 ${skill}，实际 primary=${r.json.primary_skill} workflow=${r.json.workflow}`;
      }
      return null;
    },
  });
}

cases.push({
  id: "test-resolve-export-intent",
  run: () => resolveJson("导出技能到Claude"),
  assert: (r) => {
    if (r.json.workflow !== "skill-platform-migrator") return `期望 workflow skill-platform-migrator，实际 ${r.json.workflow}`;
    return null;
  },
});

const results = [];
for (const c of cases) {
  const r = c.run();
  const err = c.assert(r);
  const pass = err === null;
  results.push({ id: c.id, pass, error: err });
  console.log(`${pass ? "PASS" : "FAIL"} ${c.id}: ${err ?? "ok"}`);
}
writeFileSync(join(outDir, "test-results.json"), JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.pass) ? 0 : 1);
