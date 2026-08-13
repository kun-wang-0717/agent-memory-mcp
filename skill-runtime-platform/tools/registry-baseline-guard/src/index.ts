#!/usr/bin/env node
import { existsSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { compareRegistry, TOOL_VERSION, type CompareOutput } from "./compare.ts";

const USAGE = `baseline-guard v${TOOL_VERSION}

用法:
  baseline-guard compare --baseline <baseline.json> --registry <registry.yaml> [--schema <schema.yaml>] [--json] [--report] [--out <dir>]

选项:
  --baseline <path>   registry-baseline-v1.json
  --registry <path>   当前 registry.yaml
  --schema <path>     可选 registry-schema-v1.2.yaml（校验 schema_version）
  --approved-manual-fields <csv>  显式批准的人工字段（BLOCKED → REVIEW_REQUIRED）
  --json              输出 JSON 到 stdout
  --report            生成 BASELINE_COMPARE_REPORT.md
  --out <dir>         报告输出目录（默认当前目录）
  --version / --help

结果: PASS / WARN / BLOCK
退出码: 0=无风险变化；1=允许变化（quality_gate/token_budget/manifest metadata/lifecycle/review/skill 内容）；2=阻断（skill 删除/增改、path 变化、schema 不兼容）`;

function parseArgs(args: string[]): { positional: string[]; opts: Record<string, string | boolean> } {
  const positional: string[] = [];
  const opts: Record<string, string | boolean> = {};
  for (const a of args) {
    if (a === "--baseline") opts.baseline = args[args.indexOf(a) + 1];
    else if (a === "--registry") opts.registry = args[args.indexOf(a) + 1];
    else if (a === "--schema") opts.schema = args[args.indexOf(a) + 1];
    else if (a === "--approved-manual-fields") opts.approvedManualFields = args[args.indexOf(a) + 1];
    else if (a === "--out") opts.out = args[args.indexOf(a) + 1];
    else if (a === "--json") opts.json = true;
    else if (a === "--report") opts.report = true;
    else if (a === "--version") opts.version = true;
    else if (a === "--help") opts.help = true;
    else positional.push(a);
  }
  return { positional, opts };
}

function toMarkdown(o: CompareOutput): string {
  const L: string[] = [];
  L.push("# BASELINE_COMPARE_REPORT\n");
  L.push(`- checked_at: ${o.checked_at}`);
  L.push(`- baseline_version: ${o.baseline_version}`);
  L.push(`- tool_version: ${o.tool_version}`);
  L.push(`- result: ${o.result}`);
  L.push(`- registry hash: ${o.registry.baseline_hash.slice(0, 16)} → ${o.registry.current_hash.slice(0, 16)}（changed: ${o.registry.hash_changed}）`);
  L.push(`- summary: changes=${o.summary.changes} | auto_allowed=${o.summary.auto_allowed} | review_required=${o.summary.review_required} | blocked=${o.summary.blocked}`);
  L.push("");
  L.push("## Checks");
  for (const [k, v] of Object.entries(o.checks)) L.push(`- ${k}: ${v}`);
  L.push("");
  L.push("## Changes");
  if (o.changes.length === 0) L.push("- 无");
  for (const c of o.changes) {
    L.push(`- [${c.classification}] risk=${c.risk} ${c.skill_id} ${c.field}: ${JSON.stringify(c.old_value)} → ${JSON.stringify(c.new_value)} — ${c.action}`);
  }
  return L.join("\n");
}

function main(): void {
  const { positional, opts } = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (opts.version) {
    console.log(TOOL_VERSION);
    process.exit(0);
  }
  const cmd = positional[0] ?? "compare";
  if (cmd !== "compare" || typeof opts.baseline !== "string" || typeof opts.registry !== "string") {
    console.error(USAGE);
    process.exit(2);
  }
  const baselinePath = resolve(opts.baseline);
  const registryPath = resolve(opts.registry);
  const schemaPath = typeof opts.schema === "string" ? resolve(opts.schema) : undefined;
  for (const p of [baselinePath, registryPath]) {
    if (!existsSync(p)) {
      console.error(`错误: 文件不存在 ${p}`);
      process.exit(2);
    }
  }
  const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
  const approved = typeof opts.approvedManualFields === "string"
    ? opts.approvedManualFields.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const out = compareRegistry(baseline, registryPath, schemaPath, approved);
  console.log(`Result: ${out.result}`);
  console.log(`changes: ${out.summary.changes} | auto_allowed: ${out.summary.auto_allowed} | review_required: ${out.summary.review_required} | blocked: ${out.summary.blocked}`);
  if (opts.json) console.log(JSON.stringify(out, null, 2));
  if (opts.report) {
    const outDir = typeof opts.out === "string" ? opts.out : process.cwd();
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "BASELINE_COMPARE_REPORT.md"), toMarkdown(out));
    writeFileSync(join(outDir, "baseline_compare.json"), JSON.stringify(out, null, 2));
    console.log(`报告已写入: ${join(outDir, "BASELINE_COMPARE_REPORT.md")}`);
  }
  process.exit(out.result === "PASS" ? 0 : out.result === "WARN" ? 1 : 2);
}

main();
