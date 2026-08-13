#!/usr/bin/env node
import { resolve } from "node:path";
import { validate, validateWithOutput, TOOL_VERSION, type ValidationResult } from "./validator.ts";

const USAGE = `dependencies-validator v${TOOL_VERSION}

用法:
  dependencies-validator validate --dependencies <dependencies-registry.yaml> --registry <registry.yaml> [--workflows <workflow-registry.yaml>] [--json <out.json>]

校验: D1 schema / D2 skill 引用 / D3 required / D4 failure_policy / D5 workflow 依赖可解析
      D6 code.scripts 路径相对且存在 / D7 code.external_code version pin
退出码: 0=PASS, 1=WARN, 2=BLOCK`;

function main(): void {
  const args = process.argv.slice(2);
  const opts: Record<string, string> = {};
  let cmd = "";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dependencies") opts.dependencies = args[i + 1];
    else if (args[i] === "--registry") opts.registry = args[i + 1];
    else if (args[i] === "--workflows") opts.workflows = args[i + 1];
    else if (args[i] === "--json") opts.json = args[i + 1];
    else if (args[i] === "--help") opts.help = "1";
    else if (!cmd && !args[i].startsWith("-")) cmd = args[i];
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (!opts.dependencies || !opts.registry) {
    console.error(USAGE);
    process.exit(2);
  }
  const inputs = {
    dependenciesPath: resolve(opts.dependencies),
    registryPath: resolve(opts.registry),
    workflowsPath: opts.workflows ? resolve(opts.workflows) : undefined,
  };
  const res: ValidationResult = opts.json ? validateWithOutput(inputs, resolve(opts.json)) : validate(inputs);
  console.log(`Result: ${res.result}`);
  console.log(`skills: ${res.skills_checked} | D1=${res.checks.D1} D2=${res.checks.D2} D3=${res.checks.D3} D4=${res.checks.D4} D5=${res.checks.D5} D6=${res.checks.D6} D7=${res.checks.D7}`);
  for (const e of res.errors) console.log(`  ERROR: ${e}`);
  for (const w of res.warnings) console.log(`  WARN: ${w}`);
  process.exit(res.result === "PASS" ? 0 : res.result === "WARN" ? 1 : 2);
}

main();