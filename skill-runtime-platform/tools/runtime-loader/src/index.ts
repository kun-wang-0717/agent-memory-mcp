#!/usr/bin/env node
import { resolve } from "node:path";
import { loadRuntime, writeLoadedRuntime, FULL_18_EXPECTED, TOOL_VERSION, type LoadResult } from "./loader.ts";

const USAGE = `runtime-loader v${TOOL_VERSION}

用法:
  runtime-loader load --manifest <runtime-manifest.json> --runtime-dir <runtime> [--output <loaded-agent-runtime.json>]

加载: runtime/runtime-manifest.json → 按 agent_type 分组加载 adapter + skill
输出: loaded-agent-runtime.json（默认写入 runtime-dir 上级目录）
退出码: 0=PASS, 1=WARN, 2=BLOCK`;

function parseArgs(args: string[]): { cmd?: string; opts: Record<string, string | boolean> } {
  const opts: Record<string, string | boolean> = {};
  let cmd: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--manifest") opts.manifest = args[i + 1];
    else if (a === "--runtime-dir") opts.runtimeDir = args[i + 1];
    else if (a === "--output") opts.output = args[i + 1];
    else if (a === "--expect-18") opts.expect18 = true;
    else if (a === "--help") opts.help = true;
    else if (a === "--version") opts.version = true;
    else if (!cmd && !a.startsWith("-")) cmd = a;
  }
  return { cmd, opts };
}

function print(r: LoadResult): void {
  console.log(`Result: ${r.result}`);
  console.log(`skills: ${r.skills_loaded}/${r.skills_total} loaded`);
  console.log(`groups: ${JSON.stringify(r.groups)}`);
  for (const e of r.errors) console.log(`  ERROR: ${e}`);
  for (const w of r.warnings) console.log(`  WARN: ${w}`);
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
  if (typeof opts.manifest !== "string" || typeof opts.runtimeDir !== "string") {
    console.error(USAGE);
    process.exit(2);
  }
  const inputs = {
    manifestPath: resolve(opts.manifest),
    runtimeDir: resolve(opts.runtimeDir),
  };
  const output = typeof opts.output === "string" ? resolve(opts.output) : resolve(inputs.runtimeDir, "..", "loaded-agent-runtime.json");
  const expected = opts.expect18 ? FULL_18_EXPECTED : {};
  const r = cmd === "load" ? writeLoadedRuntime(inputs, output, expected) : loadRuntime(inputs, expected);
  print(r);
  if (cmd === "load") console.log(`output: ${output}`);
  process.exit(r.result === "PASS" ? 0 : r.result === "WARN" ? 1 : 2);
}

main();
