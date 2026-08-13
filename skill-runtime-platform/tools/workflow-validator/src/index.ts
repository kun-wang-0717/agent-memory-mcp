#!/usr/bin/env node
import { resolve } from "node:path";
import { validateWorkflows, validateWorkflow, writeValidation, validateRegistry, writeRegistryValidation, TOOL_VERSION, type WorkflowCheck, type RegistryCheck } from "./validator.ts";
import { readFileSync } from "node:fs";
import yaml from "js-yaml";

const USAGE = `workflow-validator v${TOOL_VERSION}

用法:
  workflow-validator validate --registry <registry.yaml> --adapters <dir> --workflows <dir> [--json <out.json>]
  workflow-validator validate-one --registry <registry.yaml> --adapters <dir> --workflow <workflow.yaml>
  workflow-validator validate-registry --registry <registry.yaml> --adapters <dir> --workflows <workflow-registry.yaml> [--json <out.json>]

检查: W1 skill 存在 / W2 adapter 存在 / W3 执行顺序合法 / WR1-WR5 registry 规则
退出码: 0=PASS, 1=WARN, 2=BLOCK`;

function main(): void {
  const args = process.argv.slice(2);
  const opts: Record<string, string> = {};
  let cmd = "";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--registry") opts.registry = args[i + 1];
    else if (args[i] === "--adapters") opts.adapters = args[i + 1];
    else if (args[i] === "--workflows") opts.workflows = args[i + 1];
    else if (args[i] === "--workflow") opts.workflow = args[i + 1];
    else if (args[i] === "--workflow-registry") opts.workflowRegistry = args[i + 1];
    else if (args[i] === "--json") opts.json = args[i + 1];
    else if (args[i] === "--help") opts.help = "1";
    else if (!cmd && !args[i].startsWith("-")) cmd = args[i];
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (!opts.registry || !opts.adapters) {
    console.error(USAGE);
    process.exit(2);
  }

  let checks: WorkflowCheck[];
  let registryCheck: RegistryCheck | undefined;
  if (cmd === "validate-registry" && opts.workflows) {
    const inputs = { registryPath: resolve(opts.registry), adaptersDir: resolve(opts.adapters), workflowsDir: "" };
    registryCheck = opts.json ? writeRegistryValidation(inputs, resolve(opts.workflows), resolve(opts.json)) : validateRegistry(inputs, resolve(opts.workflows));
    checks = registryCheck.workflows;
  } else if (cmd === "validate-one" && opts.workflow) {
    const wf = yaml.load(readFileSync(resolve(opts.workflow), "utf8")) as any;
    checks = [validateWorkflow(wf, resolve(opts.registry), resolve(opts.adapters))];
  } else if (cmd === "validate" && opts.workflows) {
    const inputs = { registryPath: resolve(opts.registry), adaptersDir: resolve(opts.adapters), workflowsDir: resolve(opts.workflows) };
    checks = opts.json ? writeValidation(inputs, resolve(opts.json)) : validateWorkflows(inputs);
  } else {
    console.error(USAGE);
    process.exit(2);
  }

  for (const c of checks) {
    console.log(`[${c.result}] ${c.workflow_id}: ${c.steps} steps (W1=${c.checks.W1} W2=${c.checks.W2} W3=${c.checks.W3})`);
    for (const e of c.errors) console.log(`  ERROR: ${e}`);
    for (const w of c.warnings) console.log(`  WARN: ${w}`);
  }
  if (registryCheck) {
    console.log(`Registry: ${registryCheck.result} | ${registryCheck.workflows_checked} workflows (WR1=${registryCheck.checks.WR1} WR2=${registryCheck.checks.WR2} WR3=${registryCheck.checks.WR3} WR4=${registryCheck.checks.WR4} WR5=${registryCheck.checks.WR5})`);
    for (const e of registryCheck.errors) console.log(`  REG-ERROR: ${e}`);
    for (const w of registryCheck.warnings) console.log(`  REG-WARN: ${w}`);
  }
  const worst = registryCheck ? (registryCheck.result === "BLOCK" ? 2 : registryCheck.result === "WARN" ? 1 : 0)
    : checks.some((c) => c.result === "BLOCK") ? 2 : checks.some((c) => c.result === "WARN") ? 1 : 0;
  process.exit(worst);
}

main();
