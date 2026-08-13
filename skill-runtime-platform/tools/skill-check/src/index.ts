#!/usr/bin/env node
import { existsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runCheck, TOOL_VERSION } from "./checker.ts";
import { toMarkdown, toJson } from "./report-generator.ts";
import { TOKEN_MODES, type TokenMode } from "./token-checker.ts";

const USAGE = `skill-check v${TOOL_VERSION}

用法: skill-check <skill-path> [options]

选项:
  --json                 输出 JSON v1.1 到 stdout
  --token-mode <mode>    token 估算模式: ascii（默认）| cjk-weighted | auto
  --out <dir>            报告输出目录（默认当前目录）
  --registry <path>      可选 registry.yaml 路径（用于校验引用的 Skill）
  --no-report            不生成 SKILL_CHECK_REPORT.md
  --version              输出版本
  --help                 显示帮助

token 模式:
  ascii          characters / 4（v1 兼容默认）
  cjk-weighted   中文字符 × 1.8 + 英文/数字 × 0.25 + 符号 × 0.1
  auto           中文字符比例 > 30% 使用 cjk-weighted，否则 ascii

退出码: 0=PASS, 1=WARN, 2=FAIL`;

function parseArgs(args: string[]): { positional: string[]; opts: Record<string, string | boolean> } {
  const positional: string[] = [];
  const opts: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--json") opts.json = true;
    else if (a === "--no-report") opts.noReport = true;
    else if (a === "--out") opts.out = args[++i];
    else if (a === "--registry") opts.registry = args[++i];
    else if (a === "--token-mode") opts.tokenMode = args[++i];
    else if (a === "--version") opts.version = true;
    else if (a === "--help") opts.help = true;
    else positional.push(a);
  }
  return { positional, opts };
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
  if (positional.length !== 1) {
    console.error(USAGE);
    process.exit(2);
  }
  const tokenModeRaw = typeof opts.tokenMode === "string" ? opts.tokenMode : "ascii";
  if (!TOKEN_MODES.includes(tokenModeRaw as TokenMode)) {
    console.error(`错误: 非法 --token-mode '${tokenModeRaw}'（可选: ${TOKEN_MODES.join(" | ")}）`);
    process.exit(2);
  }
  const skillPath = resolve(positional[0]);
  if (!existsSync(skillPath) || !statSync(skillPath).isDirectory()) {
    console.error(`错误: 目录不存在 ${skillPath}`);
    process.exit(2);
  }
  const output = runCheck(skillPath, {
    registryPath: typeof opts.registry === "string" ? opts.registry : undefined,
    tokenMode: tokenModeRaw as TokenMode,
  });

  console.log(`Skill: ${output.skill_id}`);
  console.log(`Result: ${output.result}`);
  console.log(`Risk: ${output.risk_level}`);
  for (const key of ["C1", "C2", "C3", "C4", "C5", "C6"]) {
    console.log(`${key}: ${output.checks[key].status}`);
  }
  if (opts.json) {
    console.log(toJson(output));
  }
  if (!opts.noReport) {
    const outDir = typeof opts.out === "string" ? opts.out : process.cwd();
    const reportPath = join(outDir, "SKILL_CHECK_REPORT.md");
    writeFileSync(reportPath, toMarkdown(output));
    console.log(`报告已写入: ${reportPath}`);
  }
  process.exit(output.result === "PASS" ? 0 : output.result === "WARN" ? 1 : 2);
}

main();
