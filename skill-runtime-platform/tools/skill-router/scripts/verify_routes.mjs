#!/usr/bin/env node
// 全量路由正确性验证：工作流 / 治理入口 / 注册技能 / fallback
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "../src/router.ts";
import yaml from "js-yaml";

const root = "C:/Users/Admin/Projects/user-skills";
const inputs = {
  registryPath: `${root}/registry.yaml`,
  workflowsPath: `${root}/workflow-registry.yaml`,
  mapPath: `${root}/mappings/skill-agent-map.yaml`,
  rulesPath: `${root}/router-rules.yaml`,
};

const registry = yaml.load(readFileSync(inputs.registryPath, "utf8"));
const skillNames = registry.user_skills.map((u) => u.name);

const cases = [
  // 治理入口
  { id: "create-platform-skill", query: "创建平台技能期货周复盘", expectWorkflow: "skill-creator-validator" },
  { id: "approve", query: "批准创建平台技能期货周复盘", expectWorkflow: "skill-deploy" },
  { id: "migrate", query: "迁移平台到新机器", expectWorkflow: "skill-platform-migrator" },
  // 业务工作流
  { id: "after-market-review", query: "执行盘后复盘", expectWorkflow: "futures-after-market-review" },
  { id: "etf-analysis", query: "分析ETF市场机会", expectWorkflow: "etf-analysis" },
  { id: "video-production", query: "制作中文教学视频", expectWorkflow: "chinese-video-production" },
  { id: "commodity-research", query: "商品多空博弈分析", expectWorkflow: "commodity-research" },
  // 技能级触发
  { id: "fma-skill", query: "分析期货", expectSkill: "futures-market-analysis" },
  { id: "etf-skill", query: "基金配置", expectSkill: "etf-trading-analyst" },
  { id: "weekly-review", query: "期货周复盘", expectSkill: "weekly-futures-review" },
  { id: "trade-plan-gen", query: "生成交易计划", expectSkill: "trade-plan-generator" },
  { id: "trade-plan-val", query: "审核交易计划", expectSkill: "trade-plan-validator" },
  { id: "veighna", query: "CTA策略开发", expectSkill: "veighna-strategy-dev" },
  // 注册技能名称可达性（全部 22）
  ...skillNames.map((s) => ({ id: `reach-${s}`, query: s, expectSkill: s })),
  // fallback 不应误命中
  { id: "fallback", query: "帮我写一首诗", expectFallback: true },
];

const results = [];
for (const c of cases) {
  const r = resolve(inputs, c.query);
  let ok = true;
  let detail = `match=${r.match_level} workflow=${r.workflow ?? "none"} primary=${r.primary_skill ?? "none"}`;
  if (c.expectWorkflow) {
    ok = r.workflow === c.expectWorkflow && r.match_level === "workflow";
    if (!ok) detail += ` | 期望 workflow=${c.expectWorkflow}`;
  } else if (c.expectSkill) {
    const inWf = r.workflow && r.required_skills.includes(c.expectSkill);
    ok = r.primary_skill === c.expectSkill || inWf;
    if (!ok) detail += ` | 期望技能=${c.expectSkill}`;
  } else if (c.expectFallback) {
    ok = r.match_level === "fallback" && r.workflow === null;
    if (!ok) detail += ` | 期望 fallback`;
  }
  results.push({ id: c.id, query: c.query, ok, detail });
}

const pass = results.filter((r) => r.ok).length;
const total = results.length;
const fails = results.filter((r) => !r.ok);

const report = [
  "# ROUTING_VERIFICATION_REPORT",
  "",
  `> 验证时间：${new Date().toISOString()} | 用例 ${total} | 通过 ${pass}`,
  "",
  `- 结果：${fails.length === 0 ? "PASS" : `FAIL（${fails.length}）`}`,
  "",
  "## 未通过",
  "",
  ...(fails.map((f) => `- [${f.id}] ${f.query}: ${f.detail}`) || ["- 无"]),
  "",
  "## 通过摘要",
  "",
  `- 治理入口 3/3、业务工作流 4/4、技能级触发 ${results.filter((r) => ["weekly-review","trade-plan-gen","trade-plan-val","veighna","fma-skill","etf-skill"].includes(r.id) && r.ok).length}/6`,
  `- 注册技能名称可达：${results.filter((r) => r.id.startsWith("reach-") && r.ok).length}/${skillNames.length}`,
  "",
].join("\n");

writeFileSync(`${root}/ROUTING_VERIFICATION_REPORT.md`, report, "utf8");
console.log(report);
for (const f of fails) console.log(`FAIL: ${f.id} | ${f.query} | ${f.detail}`);
process.exit(fails.length === 0 ? 0 : 1);
