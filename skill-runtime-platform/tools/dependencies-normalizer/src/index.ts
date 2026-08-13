#!/usr/bin/env node
import { resolve } from "node:path";
import { analyzeRegistry, writeNormalization, TOOL_VERSION } from "./normalizer.ts";

const USAGE = `dependencies-normalizer v${TOOL_VERSION}

用法:
  dependencies-normalizer analyze --registry <registry.yaml> [--json <out.json>] [--md <out.md>]

只读分析：Registry v1.1 扁平 dependencies 数组 → {skills,tools,mcp,external} 提案
默认输出: dependencies-normalized.json + dependencies-normalization-report.md（当前目录）
退出码: 0=成功（不修改 registry）`;

function main(): void {
  const args = process.argv.slice(2);
  const opts: Record<string, string> = {};
  let cmd = "";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--registry") opts.registry = args[i + 1];
    else if (args[i] === "--json") opts.json = args[i + 1];
    else if (args[i] === "--md") opts.md = args[i + 1];
    else if (args[i] === "--help") opts.help = "1";
    else if (!cmd && !args[i].startsWith("-")) cmd = args[i];
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (!opts.registry) {
    console.error(USAGE);
    process.exit(2);
  }
  const jsonPath = resolve(opts.json ?? "dependencies-normalized.json");
  const mdPath = resolve(opts.md ?? "dependencies-normalization-report.md");
  const res = cmd === "analyze" ? writeNormalization(resolve(opts.registry), jsonPath, mdPath) : analyzeRegistry(resolve(opts.registry));
  console.log(`Result: ${res.skills_total} skills analyzed`);
  console.log(`risk: ${JSON.stringify(res.risk_distribution)}`);
  if (cmd === "analyze") console.log(`output: ${jsonPath} / ${mdPath}`);
  process.exit(0);
}

main();
