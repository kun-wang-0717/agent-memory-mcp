import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import yaml from "js-yaml";
import { deploy, freezeBaseline, enableAdapter } from "../src/deploy.ts";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const outDir = join(toolDir, "tests", "output");
const realRoot = "C:/Users/Admin/Projects/user-skills";
mkdirSync(outDir, { recursive: true });

function rmrf(p) {
  if (existsSync(p)) rmSync(p, { recursive: true, force: true });
}

function runCli(args, cwd = outDir) {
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

const entryYaml = (id, name, path) => `
  - name: ${name}
    skill_id: ${id}
    source: user-created (skills/)
    current_path: ${path}
    category: finance
    skill_type: knowledge
    invocation: manual
    recommended_invocation: manual
    risk_level: low
    dependencies: {skills: [], tools: [], mcp: [], external: []}
    agent_compatibility: any
    migration_status: keep
    context_strategy: manual_only
    duplicates: []
    analysis_note: fixture
    size: 1.0 KB
    description: ${name}
    tier: utility
    lifecycle: {status: Draft, first_seen: 2026-08-06, updated: 2026-08-06, last_reviewed: 2026-08-06}
    token_budget: {estimated_tokens: 500, default_context_cost: 0, context_mode: manual_only, estimation_method: cjk-weighted}
    upstream: {type: user_created, source: skills/, url: null, version: null, license: null}
    refactor_plan: []
    manifest: {status: draft, version: v1}
    quality_gate: {status: PASS, risk_level: LOW, checked_by: fixture, checked_at: 2026-08-06T00:00:00.000Z}
    review: {last_reviewed: 2026-08-06, reviewer: fixture, review_status: reviewed}
`.replace(/^\n/, "");

function buildProject() {
  const p = join(outDir, "fixture-project");
  rmrf(p);
  mkdirSync(join(p, "skills", "deploy-target", "tests"), { recursive: true });
  mkdirSync(join(p, "adapters"), { recursive: true });
  mkdirSync(join(p, "mappings"), { recursive: true });

  const existingPath = join(p, "skills", "existing-skill");
  mkdirSync(existingPath, { recursive: true });
  writeFileSync(join(existingPath, "SKILL.md"), "# Existing Skill\n\n测试用既有技能。\n");
  writeFileSync(join(existingPath, "skill.yaml"), `name: existing-skill\nskill_id: usr-existing\nversion: 1.0.0\n`);
  const existingEntry = entryYaml("usr-existing", "existing-skill", existingPath);
  writeFileSync(join(p, "registry.yaml"), `meta:\n  registry_name: Fixture\n  version: v1.2\nsummary: {}\nuser_skills:\n${existingEntry}\n`);
  writeFileSync(join(p, "dependencies-registry.yaml"), `version: v1\nskills:\n  usr-existing:\n    dependencies: {skills: [], tools: [], mcp: [], external: []}\n`);
  writeFileSync(join(p, "mappings", "skill-agent-map.yaml"), `version: v1\nskills:\n  usr-existing:\n    agent_binding: {agent_type: utility-agent, enabled: false, approval_required: true}\n    adapter: {mode: manual, deployment_status: draft}\n    risk: {level: LOW, review_required: false}\n`);
  writeFileSync(join(p, "adapters", "usr-existing.yaml"), `adapter_version: v1\nskill_id: usr-existing\nagent_type: utility-agent\nenabled: false\napproval_required: true\ndeployment_status: draft\nrisk_level: LOW\n`);

  // deploy-target：标准 Skill（通过 SG Gate）
  const td = join(p, "skills", "deploy-target");
  writeFileSync(join(td, "SKILL.md"), `# Deploy Target\n\n## Purpose\n部署测试技能。\n\n## When to Use\n测试。\n\n## Workflow\n1. 分析。\n\n## Input\n数据。\n\n## Output\n结果。\n\n## Constraints\n真实数据。\n`);
  writeFileSync(join(td, "skill.yaml"), `
name: deploy-target
skill_id: deploy-target
version: 1.0.0
description: 部署测试技能。
category: finance
type: analysis
tier: utility
risk_level: LOW
manifest: {version: v1}
invocation: {mode: manual, disable_model_invocation: true}
context: {context_strategy: manual_only, estimated_tokens: 600, default_context_cost: 0}
dependencies: {skills: [], tools: [{id: python, purpose: data_processing}], mcp: [], external: []}
lifecycle: {status: draft}
review: {status: pending}
workflow:
  workflow_id: deploy-target-workflow
  steps:
    - {id: main, skill: deploy-target}
`.trim());
  writeFileSync(join(td, "tests", "basic.yaml"), `manifest_exists: true\n`);
  return p;
}

const cases = [];

cases.push({
  id: "test-deploy-ok",
  run: () => {
    const p = buildProject();
    const r = deploy({ projectRoot: p, toolRoot: realRoot, skillId: "deploy-target", reason: "批准并部署 deploy-target" });
    const reg = JSON.parse(JSON.stringify(yaml.load(readFileSync(join(p, "registry.yaml"), "utf8"))));
    const found = reg.user_skills.some((u) => u.skill_id === "deploy-target");
    const adapter = existsSync(join(p, "adapters", "deploy-target.yaml"));
    const manifest = existsSync(join(p, "runtime", "runtime-manifest.json"));
    const report = existsSync(join(p, "DEPLOY_REPORT_deploy-target.md"));
    const backup = r.backup_path && existsSync(r.backup_path);
    const libCopy = existsSync(join(p, "skill-library", "deploy-target", "skill.yaml"));
    const regPath = yaml.load(readFileSync(join(p, "registry.yaml"), "utf8")).user_skills.find((u) => u.skill_id === "deploy-target")?.current_path ?? "";
    return { r, found, adapter, manifest, report, backup, libCopy, regPath };
  },
  assert: (x) => {
    if (x.r.result === "BLOCK") return `部署被 BLOCK: ${JSON.stringify(x.r.errors)}`;
    if (!x.found) return "registry 未新增条目";
    if (!x.adapter) return "adapter 未创建";
    if (!x.manifest) return "runtime 未同步";
    if (!x.report) return "DEPLOY_REPORT 未生成";
    if (!x.backup) return "backup 未生成";
    if (x.r.before_hash === x.r.after_hash) return "hash 应变化";
    if (!x.libCopy) return "技能应自动复制进中央库 skill-library";
    if (!x.regPath.includes("skill-library")) return `current_path 应指向中央库，实际 ${x.regPath}`;
    return null;
  },
});

cases.push({
  id: "test-duplicate-block",
  run: () => {
    const p = buildProject();
    deploy({ projectRoot: p, toolRoot: realRoot, skillId: "deploy-target", reason: "first" });
    const r = deploy({ projectRoot: p, toolRoot: realRoot, skillId: "deploy-target", reason: "second" });
    return r;
  },
  assert: (r) => {
    if (r.result !== "BLOCK") return "重复部署应 BLOCK";
    if (!r.errors.some((e) => e.includes("重复部署"))) return "应包含重复部署错误";
    return null;
  },
});

cases.push({
  id: "test-gate-block",
  run: () => {
    const p = buildProject();
    // 破坏 dependencies（字符串列表）→ SG004 BLOCK
    const td = join(p, "skills", "deploy-target", "skill.yaml");
    writeFileSync(td, readFileSync(td, "utf8").replace("dependencies: {skills: [], tools: [{id: python, purpose: data_processing}], mcp: [], external: []}", "dependencies: [FTShare MCP]"));
    const r = deploy({ projectRoot: p, toolRoot: realRoot, skillId: "deploy-target", reason: "bad deps" });
    const reg = readFileSync(join(p, "registry.yaml"), "utf8");
    return { r, unchanged: !reg.includes("deploy-target") };
  },
  assert: (x) => {
    if (x.r.result !== "BLOCK") return "Gate BLOCK 时部署应 BLOCK";
    if (!x.unchanged) return "BLOCK 时 registry 不应被修改";
    return null;
  },
});

cases.push({
  id: "test-cli-no-confirm",
  run: () => {
    const p = buildProject();
    const r = runCli(["deploy", "--skill", "deploy-target", "--reason", "test", "--root", p]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `无 --confirm 应退出码 2，实际 ${r.code}`;
    return null;
  },
});

cases.push({
  id: "test-cli-deploy",
  run: () => {
    const p = buildProject();
    const r = runCli(["deploy", "--skill", "deploy-target", "--reason", "批准并部署 deploy-target", "--confirm", "--root", p, "--tool-root", realRoot]);
    return { r, deployed: existsSync(join(p, "DEPLOY_REPORT_deploy-target.md")) };
  },
  assert: (x) => {
    if (x.r.code === 2) return `CLI 部署 BLOCK: ${x.r.stdout}`;
    if (!x.deployed) return "CLI 部署未生成报告";
    return null;
  },
});

cases.push({
  id: "test-freeze-baseline",
  run: () => {
    const p = buildProject();
    const r = freezeBaseline({ projectRoot: p, toolRoot: realRoot });
    const v22 = existsSync(join(p, "registry-baseline-v2.2.json"));
    const report = existsSync(join(p, "BASELINE_V22_FREEZE_REPORT.md"));
    const guard = r.guard_result;
    return { r, v22, report, guard };
  },
  assert: (x) => {
    if (x.r.result === "BLOCK") return `freeze BLOCK: ${JSON.stringify(x.r.errors)}`;
    if (!x.v22) return "v2.2 baseline 未生成";
    if (!x.report) return "冻结报告未生成";
    if (x.guard !== "PASS") return `guard 应 PASS，实际 ${x.guard}`;
    return null;
  },
});

cases.push({
  id: "test-enable",
  run: () => {
    const p = buildProject();
    deploy({ projectRoot: p, toolRoot: realRoot, skillId: "deploy-target", reason: "deploy first" });
    const r = enableAdapter({ projectRoot: p, skillId: "deploy-target", reason: "批准启用 deploy-target", toolRoot: realRoot });
    const adapter = yaml.load(readFileSync(join(p, "adapters", "deploy-target.yaml"), "utf8"));
    const report = existsSync(join(p, "ENABLE_REPORT_deploy-target.md"));
    return { r, adapter, report };
  },
  assert: (x) => {
    if (x.r.result === "BLOCK") return `enable BLOCK: ${JSON.stringify(x.r.errors)}`;
    if (x.adapter.enabled !== true) return "enabled 应为 true";
    if (x.adapter.deployment_status !== "approved") return "deployment_status 应为 approved";
    if (!x.report) return "ENABLE_REPORT 未生成";
    return null;
  },
});

cases.push({
  id: "test-enable-unknown",
  run: () => {
    const p = buildProject();
    const r = enableAdapter({ projectRoot: p, skillId: "no-such-skill", reason: "test", toolRoot: realRoot });
    return r;
  },
  assert: (r) => {
    if (r.result !== "BLOCK") return "未知技能 enable 应 BLOCK";
    return null;
  },
});

cases.push({
  id: "test-cli-deploy-full",
  run: () => {
    const p = buildProject();
    const r = runCli(["deploy", "--skill", "deploy-target", "--reason", "批准并部署（冻结+启用）", "--confirm", "--root", p, "--tool-root", realRoot, "--freeze-baseline", "--enable"]);
    const v22 = existsSync(join(p, "registry-baseline-v2.2.json"));
    const adapter = existsSync(join(p, "adapters", "deploy-target.yaml")) ? yaml.load(readFileSync(join(p, "adapters", "deploy-target.yaml"), "utf8")) : null;
    const report = existsSync(join(p, "DEPLOY_REPORT_deploy-target.md")) ? readFileSync(join(p, "DEPLOY_REPORT_deploy-target.md"), "utf8") : "";
    return { r, v22, adapter, report };
  },
  assert: (x) => {
    if (x.r.code === 2) return `CLI 全流程 BLOCK: ${x.r.stdout}`;
    if (!x.v22) return "v2.2 baseline 未生成";
    if (!x.adapter || x.adapter.enabled !== true) return "enable 未生效";
    if (!x.report.includes("baseline v2.2") || !x.report.includes("enable:")) return "DEPLOY_REPORT 缺少冻结/enable 记录";
    return null;
  },
});

cases.push({
  id: "test-cli-up-oneshot",
  run: () => {
    const p = buildProject();
    const r = runCli(["up", "--skill", "deploy-target", "--reason", "创建平台技能 deploy-target 并启用", "--confirm", "--root", p, "--tool-root", realRoot]);
    const v22 = existsSync(join(p, "registry-baseline-v2.2.json"));
    const adapter = existsSync(join(p, "adapters", "deploy-target.yaml")) ? yaml.load(readFileSync(join(p, "adapters", "deploy-target.yaml"), "utf8")) : null;
    const report = existsSync(join(p, "DEPLOY_REPORT_deploy-target.md")) ? readFileSync(join(p, "DEPLOY_REPORT_deploy-target.md"), "utf8") : "";
    return { r, v22, adapter, report };
  },
  assert: (x) => {
    if (x.r.code === 2) return `CLI up BLOCK: ${x.r.stdout}`;
    if (!x.v22) return "baseline v2.2 未生成";
    if (!x.adapter || x.adapter.enabled !== true || x.adapter.deployment_status !== "approved") return "enable 未生效";
    if (!x.report.includes("baseline v2.2") || !x.report.includes("enable:")) return "DEPLOY_REPORT 缺少冻结/enable 记录";
    return null;
  },
});

cases.push({
  id: "test-cli-approve",
  run: () => {
    const p = buildProject();
    const r = runCli(["approve", "--skill", "deploy-target", "--reason", "批准创建平台技能 deploy-target", "--confirm", "--root", p, "--tool-root", realRoot]);
    const v22 = existsSync(join(p, "registry-baseline-v2.2.json"));
    const adapter = existsSync(join(p, "adapters", "deploy-target.yaml")) ? yaml.load(readFileSync(join(p, "adapters", "deploy-target.yaml"), "utf8")) : null;
    const report = existsSync(join(p, "DEPLOY_REPORT_deploy-target.md")) ? readFileSync(join(p, "DEPLOY_REPORT_deploy-target.md"), "utf8") : "";
    return { r, v22, adapter, report };
  },
  assert: (x) => {
    if (x.r.code === 2) return `CLI approve BLOCK: ${x.r.stdout}`;
    if (!x.v22) return "baseline v2.2 未生成";
    if (!x.adapter || x.adapter.enabled !== true || x.adapter.deployment_status !== "approved") return "enable 未生效";
    if (!x.report.includes("批准")) return "DEPLOY_REPORT 应记录批准原因";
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
