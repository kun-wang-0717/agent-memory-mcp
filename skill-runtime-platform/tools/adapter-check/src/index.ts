#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import yaml from "js-yaml";
import { validateRegistry, TOOL_VERSION, type AdapterCheckOutput } from "./checker.ts";

const USAGE = `adapter-check v${TOOL_VERSION}

用法:
  adapter-check validate --registry <registry.yaml> --baseline <baseline-v2.json> [--json] [--report] [--out <dir>]

检查规则:
  A1 manifest.version=v1 | A2 quality_gate.status∈PASS/WARN | A3 risk_level（HIGH 需确认）
  A4 invocation/context（adapter_mode）| A5 token_budget | A6 dependencies | A7 review_status

退出码: 0=PASS, 1=WARN, 2=BLOCK`;

function parseArgs(args: string[]): { positional: string[]; opts: Record<string, string | boolean> } {
  const positional: string[] = [];
  const opts: Record<string, string | boolean> = {};
  for (const a of args) {
    if (a === "--registry") opts.registry = args[args.indexOf(a) + 1];
    else if (a === "--baseline") opts.baseline = args[args.indexOf(a) + 1];
    else if (a === "--out") opts.out = args[args.indexOf(a) + 1];
    else if (a === "--json") opts.json = true;
    else if (a === "--report") opts.report = true;
    else if (a === "--version") opts.version = true;
    else if (a === "--help") opts.help = true;
    else positional.push(a);
  }
  return { positional, opts };
}

function toMarkdown(o: AdapterCheckOutput): string {
  const L: string[] = [];
  L.push("# ADAPTER_CHECK_REPORT\n");
  L.push(`- checked_at: ${o.checked_at}`);
  L.push(`- tool_version: ${o.tool_version}`);
  L.push(`- registry hash: ${o.registry_hash.slice(0, 16)}…（baseline synced: ${o.baseline_synced}）`);
  L.push(`- result: ${o.result}\n`);
  L.push("| skill_id | status | risk | adapter_mode | deps | review | warnings |");
  L.push("|---|---|---|---|---|---|---|");
  for (const s of o.skills) {
    L.push(`| ${s.skill_id} | ${s.adapter_status} | ${s.risk_level} | ${s.adapter_mode} | ${s.dependency_status.replace(/\|/g, "/")} | ${s.review_status} | ${s.warnings.join("; ")} |`);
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
  const cmd = positional[0] ?? "validate";
  if (cmd !== "validate" || typeof opts.registry !== "string" || typeof opts.baseline !== "string") {
    console.error(USAGE);
    process.exit(2);
  }
  const regPath = resolve(opts.registry);
  const basePath = resolve(opts.baseline);
  if (!existsSync(regPath) || !existsSync(basePath)) {
    console.error("错误: registry 或 baseline 文件不存在");
    process.exit(2);
  }
  const registry = yaml.load(readFileSync(regPath, "utf8")) as any;
  const baseline = JSON.parse(readFileSync(basePath, "utf8")) as any;
  const hash = createHash("sha256").update(readFileSync(regPath)).digest("hex");
  const out = validateRegistry(registry, baseline, hash);
  console.log(`Result: ${out.result}`);
  console.log(`skills: ${out.skills.length} | baseline_synced: ${out.baseline_synced}`);
  if (opts.json) console.log(JSON.stringify(out, null, 2));
  if (opts.report) {
    const outDir = typeof opts.out === "string" ? opts.out : process.cwd();
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "ADAPTER_CHECK_REPORT.md"), toMarkdown(out));
    writeFileSync(join(outDir, "adapter_check.json"), JSON.stringify(out, null, 2));
    console.log(`报告已写入: ${join(outDir, "ADAPTER_CHECK_REPORT.md")}`);
  }
  process.exit(out.result === "PASS" ? 0 : out.result === "WARN" ? 1 : 2);
}

main();
