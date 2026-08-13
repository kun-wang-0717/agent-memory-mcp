#!/usr/bin/env node
import { existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { validateRegistry, TOOL_VERSION } from "./validator.ts";
import { toTerminal, toJson } from "./report-generator.ts";

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SCHEMA = join(here, "..", "schemas", "registry-schema-v1.2.yaml");

const USAGE = `registry-validator v${TOOL_VERSION}

用法:
  registry-validator check --registry <registry.yaml> [--schema <schema.yaml>] [--expected-skills <n>] [--json]

选项:
  --registry <path>     registry.yaml 路径（只读）
  --schema <path>       默认: ${DEFAULT_SCHEMA}
  --expected-skills <n> 期望 skill 数量（缺省不校验数量）
  --json                输出 JSON 到 stdout
  --version / --help

退出码: 0=PASS, 1=WARN, 2=FAIL（或参数错误）`;

function main(): void {
  const args = process.argv.slice(2);
  const opts: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (const a of args) {
    if (a === "--registry") opts.registry = args[args.indexOf(a) + 1];
    else if (a === "--schema") opts.schema = args[args.indexOf(a) + 1];
    else if (a === "--expected-skills") opts.expectedSkills = args[args.indexOf(a) + 1];
    else if (a === "--json") opts.json = true;
    else if (a === "--version") opts.version = true;
    else if (a === "--help") opts.help = true;
    else positional.push(a);
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (opts.version) {
    console.log(TOOL_VERSION);
    process.exit(0);
  }
  const cmd = positional[0] ?? "check";
  if (cmd !== "check" || typeof opts.registry !== "string" || !opts.registry) {
    console.error(USAGE);
    process.exit(2);
  }
  const registryPath = resolve(opts.registry);
  const schemaPath = typeof opts.schema === "string" ? resolve(opts.schema) : DEFAULT_SCHEMA;
  if (!existsSync(registryPath)) {
    console.error(`错误: registry 文件不存在 ${registryPath}`);
    process.exit(2);
  }
  if (!existsSync(schemaPath)) {
    console.error(`错误: schema 文件不存在 ${schemaPath}`);
    process.exit(2);
  }
  const expected = opts.expectedSkills !== undefined ? Number(opts.expectedSkills) : undefined;
  const output = validateRegistry(registryPath, schemaPath, Number.isFinite(expected) ? expected : undefined);
  if (opts.json) {
    console.log(toJson(output));
  } else {
    console.log(toTerminal(output));
  }
  process.exit(output.result === "PASS" ? 0 : output.result === "WARN" ? 1 : 2);
}

main();
