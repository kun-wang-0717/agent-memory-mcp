#!/usr/bin/env node
import { deploy, freezeBaseline, enableAdapter, TOOL_VERSION, type DeployResult, type FreezeResult, type EnableResult } from "./deploy.ts";

const USAGE = `skill-deploy v${TOOL_VERSION}

单命令部署：人工批准（--confirm）后一次完成 registry 写入 + adapter 实例 + mapping + sync + 验证 + 报告。

用法:
  skill-deploy deploy --skill <skill_id> --reason "<自然语言批准原因>" --confirm [--root <项目根>] [--freeze-baseline] [--enable]
  skill-deploy approve --skill <skill_id> --reason "批准创建平台技能 X" --confirm
      # 一条命令“批准”：Gate 复核 + 部署 + 冻结 baseline + enable（一次确认）
  skill-deploy up --skill <skill_id> --confirm（同 approve，别名）
  skill-deploy freeze-baseline [--root <项目根>]
  skill-deploy enable --skill <skill_id> --reason "<批准原因>"

安全要求:
  - 必须 --confirm（即人工批准，原因写入 DEPLOY_REPORT）
  - Gate 为 BLOCK 时拒绝部署
  - adapter 保持 enabled=false / approval_required=true / draft
  - 自动备份 registry.yaml + 记录 before/after hash
  - --freeze-baseline: 部署后冻结 baseline v2.2（guard 转 PASS）
  - --enable: 部署后批准 enable（adapter enabled=true / approved；需另行确认）

退出码: 0=PASS, 1=WARN, 2=BLOCK`;

function main(): void {
  const args = process.argv.slice(2);
  const opts: Record<string, string> = {};
  let cmd = "";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--skill") opts.skill = args[i + 1];
    else if (args[i] === "--reason") opts.reason = args[i + 1];
    else if (args[i] === "--root") opts.root = args[i + 1];
    else if (args[i] === "--tool-root") opts.toolRoot = args[i + 1];
    else if (args[i] === "--freeze-baseline") opts.freezeBaseline = "1";
    else if (args[i] === "--enable") opts.enable = "1";
    else if (args[i] === "--confirm") opts.confirm = "1";
    else if (args[i] === "--help") opts.help = "1";
    else if (args[i] === "--version") opts.version = "1";
    else if (!cmd && !args[i].startsWith("-")) cmd = args[i];
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (opts.version) {
    console.log(TOOL_VERSION);
    process.exit(0);
  }
  const root = opts.root ?? process.cwd();
  const toolRoot = opts.toolRoot;

  if (cmd === "freeze-baseline") {
    const r: FreezeResult = freezeBaseline({ projectRoot: root, toolRoot });
    console.log(`Result: ${r.result}`);
    console.log(`baseline: ${r.baseline_path}`);
    console.log(`registry hash: ${r.registry_hash}`);
    console.log(`guard: ${r.guard_result}`);
    console.log(`report: ${r.report_path}`);
    process.exit(r.result === "PASS" ? 0 : r.result === "WARN" ? 1 : 2);
  }

  if (cmd === "enable") {
    if (!opts.skill) {
      console.error(USAGE);
      process.exit(2);
    }
    const r: EnableResult = enableAdapter({ projectRoot: root, skillId: opts.skill, reason: opts.reason ?? "approved enable", toolRoot });
    console.log(`Result: ${r.result}`);
    console.log(`adapter: ${r.adapter_path}`);
    console.log(`report: ${r.report_path}`);
    process.exit(r.result === "PASS" ? 0 : r.result === "WARN" ? 1 : 2);
  }

  if (cmd === "up" || cmd === "approve") {
    if (!opts.skill || opts.confirm !== "1") {
      console.error(USAGE);
      process.exit(2);
    }
    const action = cmd === "approve" ? "批准" : "一键上线";
    const r: DeployResult = deploy({
      projectRoot: root,
      skillId: opts.skill,
      reason: opts.reason ?? `批准创建平台技能 ${opts.skill}`,
      toolRoot,
      freezeBaseline: true,
      enable: true,
    });
    console.log(`Result: ${r.result}`);
    console.log(`skill: ${r.skill_id}（${action}：deploy + freeze-baseline + enable 一键完成）`);
    for (const e of r.errors) console.log(`  ERROR: ${e}`);
    for (const w of r.warnings) console.log(`  WARN: ${w}`);
    if (r.report_path) console.log(`report: ${r.report_path}`);
    process.exit(r.result === "PASS" ? 0 : r.result === "WARN" ? 1 : 2);
  }

  if (cmd !== "deploy" || !opts.skill || opts.confirm !== "1") {
    console.error(USAGE);
    process.exit(2);
  }
  const r: DeployResult = deploy({
    projectRoot: root,
    skillId: opts.skill,
    reason: opts.reason ?? "approved via skill-deploy",
    toolRoot,
    freezeBaseline: opts.freezeBaseline === "1",
    enable: opts.enable === "1",
  });
  console.log(`Result: ${r.result}`);
  console.log(`skill: ${r.skill_id}`);
  for (const e of r.errors) console.log(`  ERROR: ${e}`);
  for (const w of r.warnings) console.log(`  WARN: ${w}`);
  if (r.report_path) console.log(`report: ${r.report_path}`);
  if (r.before_hash) console.log(`hash: ${r.before_hash.slice(0, 12)}... -> ${r.after_hash.slice(0, 12)}...`);
  process.exit(r.result === "PASS" ? 0 : r.result === "WARN" ? 1 : 2);
}

main();
