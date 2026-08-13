#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { applySync, rollbackSync, validate, TOOL_VERSION, type SyncValidation } from "./sync.ts";

const DEFAULT_RUNTIME = resolve(process.cwd(), "runtime");

const USAGE = `skill-sync v${TOOL_VERSION}

用法:
  skill-sync validate --registry <yaml> --map <map.yaml> --adapters <dir> [--runtime <dir>]
  skill-sync plan    （同上，生成 SYNC_PLAN.md）
  skill-sync apply   （同上，构建 runtime/ + runtime-manifest.json）
  skill-sync rollback --runtime <dir>

检查: S1 adapter/registry / S2 adapter-map 一致 / S3 skill path / S4 hash / S5 幂等
退出码: 0=PASS, 1=WARN, 2=BLOCK`;

function parseArgs(args: string[]): { cmd?: string; opts: Record<string, string | boolean> } {
  const opts: Record<string, string | boolean> = {};
  let cmd: string | undefined;
  for (const a of args) {
    if (a === "--registry") opts.registry = args[args.indexOf(a) + 1];
    else if (a === "--map") opts.map = args[args.indexOf(a) + 1];
    else if (a === "--adapters") opts.adapters = args[args.indexOf(a) + 1];
    else if (a === "--runtime") opts.runtime = args[args.indexOf(a) + 1];
    else if (a === "--help") opts.help = true;
    else if (a === "--version") opts.version = true;
    else if (!cmd && !a.startsWith("-")) cmd = a;
  }
  return { cmd, opts };
}

function inputsOf(opts: Record<string, string | boolean>) {
  if (typeof opts.registry !== "string" || typeof opts.map !== "string" || typeof opts.adapters !== "string") {
    console.error(USAGE);
    process.exit(2);
  }
  return {
    registryPath: resolve(opts.registry),
    mapPath: resolve(opts.map),
    adaptersDir: resolve(opts.adapters),
    runtimeDir: typeof opts.runtime === "string" ? resolve(opts.runtime) : DEFAULT_RUNTIME,
  };
}

function printValidation(v: SyncValidation): void {
  console.log(`Result: ${v.result}`);
  console.log(`skills: ${v.skills_ok}/${v.skills_total}`);
  for (const e of v.errors) console.log(`  ERROR: ${e}`);
  for (const w of v.warnings) console.log(`  WARN: ${w}`);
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
  const inputs = inputsOf(opts);
  if (cmd === "validate") {
    const v = validate(inputs);
    printValidation(v);
    process.exit(v.result === "PASS" ? 0 : v.result === "WARN" ? 1 : 2);
  }
  if (cmd === "plan") {
    const v = validate(inputs);
    mkdirSync(inputs.runtimeDir, { recursive: true });
    const md = [
      "# SYNC_PLAN\n",
      `- registry: ${inputs.registryPath}`,
      `- mapping: ${inputs.mapPath}`,
      `- adapters: ${inputs.adaptersDir}`,
      `- validate: ${v.result}（${v.skills_ok}/${v.skills_total}）`,
      `- 将同步 ${v.skills_total} 个技能到 runtime/（agents/<type>/ + adapters/ + runtime-manifest.json）`,
    ].join("\n");
    writeFileSync(join(inputs.runtimeDir, "SYNC_PLAN.md"), md);
    printValidation(v);
    process.exit(v.result === "PASS" ? 0 : v.result === "WARN" ? 1 : 2);
  }
  if (cmd === "apply") {
    const v = validate(inputs);
    if (v.result === "BLOCK") {
      printValidation(v);
      process.exit(2);
    }
    const manifest = applySync(inputs);
    console.log(`APPLIED: ${manifest.skills.length} skills -> ${inputs.runtimeDir}`);
    console.log(`runtime-manifest.json generated (adapter_hash + skill_hash recorded)`);
    process.exit(0);
  }
  if (cmd === "rollback") {
    const ok = rollbackSync(typeof opts.runtime === "string" ? resolve(opts.runtime) : DEFAULT_RUNTIME);
    console.log(ok ? "ROLLED_BACK（runtime-manifest 恢复 .bak）" : "NO_BACKUP_FOUND");
    process.exit(ok ? 0 : 1);
  }
  console.error(USAGE);
  process.exit(2);
}

main();
