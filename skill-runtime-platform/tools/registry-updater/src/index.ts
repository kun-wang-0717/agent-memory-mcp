#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import yaml from "js-yaml";
import { buildPlan, TOOL_VERSION, type UpdatePlan } from "./updater.ts";
import { applyPlan, type ApplyResult } from "./apply.ts";

const USAGE = `registry-updater v${TOOL_VERSION}

用法:
  registry-updater plan --registry <registry.yaml> --check <skill-check.json> [options]
  registry-updater apply --registry <registry.yaml> --plan <plan.yaml> [--backup-dir ./backup] [--confirm] [--dry-run]

plan 选项:
  --registry <path>    registry.yaml 路径（只读）
  --check <path>       skill-check CLI v1.1 JSON 输出
  --skill-yaml <path>  可选 skill.yaml（用于人工字段冲突检测）
  --out <dir>          输出目录（默认当前目录）
  --json               同时输出 plan JSON 到 stdout
  --dry-run            显式 dry-run（默认即为 dry-run，永不写 registry）

apply 选项:
  --registry <path>    registry.yaml 路径（应用目标）
  --plan <path>        REGISTRY_UPDATE_PLAN.yaml（必须已审核）
  --backup-dir <dir>   备份目录（默认 ./backup）
  --confirm            确认执行（必须；否则 CONFIRMATION_REQUIRED）
  --dry-run            只模拟 apply，不写文件

  --version / --help

退出码: 0=成功；1=校验失败/apply 失败；2=参数错误/确认缺失`;

function parseArgs(args: string[]): { cmd?: string; positional: string[]; opts: Record<string, string | boolean> } {
  const positional: string[] = [];
  const opts: Record<string, string | boolean> = {};
  let cmd: string | undefined;
  for (const a of args) {
    if (a === "--registry") opts.registry = args[args.indexOf(a) + 1];
    else if (a === "--check") opts.check = args[args.indexOf(a) + 1];
    else if (a === "--skill-yaml") opts.skillYaml = args[args.indexOf(a) + 1];
    else if (a === "--plan") opts.plan = args[args.indexOf(a) + 1];
    else if (a === "--backup-dir") opts.backupDir = args[args.indexOf(a) + 1];
    else if (a === "--out") opts.out = args[args.indexOf(a) + 1];
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--confirm") opts.confirm = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--version") opts.version = true;
    else if (a === "--help") opts.help = true;
    else if (!cmd && !a.startsWith("-")) cmd = a;
    else positional.push(a);
  }
  return { cmd, positional, opts };
}

function loadYaml(path: string): any {
  return yaml.load(readFileSync(resolve(path), "utf8"));
}

function loadJson(path: string): any {
  return JSON.parse(readFileSync(resolve(path), "utf8"));
}

function planToYaml(plan: UpdatePlan): string {
  return yaml.dump(plan, { noRefs: true, lineWidth: 100 });
}

function planToMarkdown(plan: UpdatePlan): string {
  const L: string[] = [];
  L.push("# REGISTRY_UPDATE_PLAN\n");
  L.push("## 1. 输入信息");
  L.push(`- generated_at: ${plan.generated_at}`);
  L.push(`- tool_version: ${plan.tool_version}`);
  L.push(`- dry_run: ${plan.dry_run}`);
  L.push(`- registry: ${plan.inputs.registry}`);
  L.push(`- check: ${plan.inputs.check}`);
  if (plan.inputs.skill_yaml) L.push(`- skill_yaml: ${plan.inputs.skill_yaml}`);
  L.push("");
  L.push("## 2. 修改统计");
  L.push(`- skills: ${plan.summary.skills}`);
  L.push(`- changes: ${plan.summary.changes}`);
  L.push(`- manual_review: ${plan.summary.manual_review}`);
  L.push(`- validation: ${plan.summary.validation}\n`);
  for (const s of plan.skills) {
    L.push(`## 3. 技能: ${s.skill_id}`);
    L.push(`### 字段变化（自动）`);
    if (s.changes.length === 0) L.push("- 无");
    for (const c of s.changes) {
      L.push(`- ${c.field}: ${JSON.stringify(c.old)} → ${JSON.stringify(c.new)}（source=${c.source}，${c.reason}）`);
    }
    L.push(`### 自动更新字段`);
    L.push(`- ${s.changes.map((c) => c.field).join("、") || "无"}`);
    L.push(`### 人工审核字段`);
    if (s.manual_review.length === 0) {
      L.push("- 无冲突");
    } else {
      for (const m of s.manual_review) {
        L.push(`- ${m.field}: ${JSON.stringify(m.old)} → ${JSON.stringify(m.proposed)}（${m.reason}）`);
      }
    }
    L.push(`### 校验`);
    L.push(`- ${s.validation.status}${s.validation.errors.length ? "：" + s.validation.errors.join("；") : ""}`);
  }
  L.push("");
  L.push("## 风险");
  if (plan.summary.validation === "FAIL") {
    L.push("- Schema 校验失败：禁止生成 apply 结果，必须先修正输入。");
  }
  if (plan.summary.manual_review > 0) {
    L.push("- 存在人工字段冲突（MANUAL_REVIEW_REQUIRED）：需人工确认后方可推进。");
  }
  if (plan.summary.changes === 0 && plan.summary.validation === "PASS") {
    L.push("- 无自动字段变化（幂等：registry 已是最新）。");
  }
  return L.join("\n");
}

function cmdPlan(opts: Record<string, string | boolean>): void {
  const registryPath = typeof opts.registry === "string" ? opts.registry : "";
  const checkPath = typeof opts.check === "string" ? opts.check : "";
  if (!registryPath || !checkPath) {
    console.error("错误: plan 需要 --registry 与 --check");
    console.error(USAGE);
    process.exit(2);
  }
  if (!existsSync(resolve(registryPath)) || !existsSync(resolve(checkPath))) {
    console.error("错误: registry 或 check 文件不存在");
    process.exit(2);
  }
  const skillYamlPath = typeof opts.skillYaml === "string" ? opts.skillYaml : undefined;
  const plan = buildPlan(loadJson(checkPath), loadYaml(registryPath), {
    registryPath,
    checkPath,
    skillYamlPath,
    skillYamlDoc: skillYamlPath && existsSync(resolve(skillYamlPath)) ? loadYaml(skillYamlPath) : undefined,
    dryRun: true,
  });
  const outDir = typeof opts.out === "string" ? opts.out : process.cwd();
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "REGISTRY_UPDATE_PLAN.yaml"), planToYaml(plan));
  writeFileSync(join(outDir, "REGISTRY_UPDATE_PLAN.md"), planToMarkdown(plan));
  writeFileSync(join(outDir, "REGISTRY_UPDATE_PLAN.json"), JSON.stringify(plan, null, 2));
  if (opts.json) {
    console.log(JSON.stringify(plan, null, 2));
  } else {
    console.log(`skill_id: ${plan.skills[0]?.skill_id}`);
    console.log(`validation: ${plan.summary.validation}`);
    console.log(`changes: ${plan.summary.changes} | manual_review: ${plan.summary.manual_review}`);
    console.log(`计划已写入: ${outDir}\\REGISTRY_UPDATE_PLAN.yaml|.md|.json`);
  }
  process.exit(plan.summary.validation === "FAIL" ? 1 : 0);
}

function cmdApply(opts: Record<string, string | boolean>): void {
  const registryPath = typeof opts.registry === "string" ? opts.registry : "";
  const planPath = typeof opts.plan === "string" ? opts.plan : "";
  if (!registryPath || !planPath) {
    console.error("错误: apply 需要 --registry 与 --plan");
    console.error(USAGE);
    process.exit(2);
  }
  if (!existsSync(resolve(registryPath)) || !existsSync(resolve(planPath))) {
    console.error("错误: registry 或 plan 文件不存在");
    process.exit(2);
  }
  const result: ApplyResult = applyPlan({
    registryPath,
    planPath,
    backupDir: typeof opts.backupDir === "string" ? opts.backupDir : "./backup",
    confirm: opts.confirm === true,
    dryRun: opts.dryRun === true,
  });
  console.log(`status: ${result.status}`);
  console.log(`message: ${result.message}`);
  if (result.backup_path) console.log(`backup: ${result.backup_path}`);
  if (result.before_hash) console.log(`before_hash: ${result.before_hash.slice(0, 16)}...`);
  if (result.after_hash) console.log(`after_hash: ${result.after_hash.slice(0, 16)}...`);
  if (result.rollback?.report_path) console.log(`rollback_report: ${result.rollback.report_path}`);
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  }
  if (result.status === "CONFIRMATION_REQUIRED") process.exit(2);
  if (result.status === "FAILED") process.exit(1);
  process.exit(0);
}

function main(): void {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (opts.version) {
    console.log(TOOL_VERSION);
    process.exit(0);
  }
  if (cmd === "plan") {
    cmdPlan(opts);
    return;
  }
  if (cmd === "apply") {
    cmdApply(opts);
    return;
  }
  console.error(USAGE);
  process.exit(2);
}

main();
