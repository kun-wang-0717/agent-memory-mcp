#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import yaml from "js-yaml";

export const TOOL_VERSION = "2.0.0";

function sha256File(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

// 与 baseline v1（Python dir_hash）一致：含 __pycache__，文件按字母序，目录按 readdirSync 顺序
function dirHash(root: string): string {
  const h = createHash("sha256");
  const walk = (d: string): void => {
    const entries = readdirSync(d, { withFileTypes: true });
    const files = entries.filter((e) => e.isFile()).map((e) => e.name).sort();
    for (const fn of files) {
      const p = join(d, fn);
      h.update(p.slice(root.length + 1));
      h.update("\0");
      h.update(readFileSync(p));
    }
    for (const e of entries) {
      if (e.isDirectory() && e.name !== "node_modules") walk(join(d, e.name));
    }
  };
  walk(root);
  return h.digest("hex");
}

const MANUAL_FIELDS = ["category", "description", "dependencies", "invocation", "context_strategy", "agent_compatibility", "tier", "upstream"];

export function generateBaseline(registryPath: string, schemaPath: string): any {
  const reg = yaml.load(readFileSync(registryPath, "utf8")) as any;
  const schema = yaml.load(readFileSync(schemaPath, "utf8")) as any;
  const skills = (reg.user_skills ?? []).map((u: any) => {
    const manual: Record<string, unknown> = {};
    for (const f of MANUAL_FIELDS) if (u[f] !== undefined) manual[f] = u[f];
    return {
      skill_id: u.skill_id,
      name: u.name,
      current_path: u.current_path,
      skill_hash: dirHash(u.current_path),
      skill_yaml_hash: existsSync(join(u.current_path, "skill.yaml")) ? sha256File(join(u.current_path, "skill.yaml")) : null,
      manifest: u.manifest ?? null,
      quality_gate: u.quality_gate ?? null,
      token_budget: u.token_budget ?? null,
      lifecycle: u.lifecycle ?? null,
      review: u.review ?? null,
      manual_fields: manual,
    };
  });
  const registry = {
    path: registryPath,
    sha256: sha256File(registryPath),
    schema_version: String(schema?.schema_version ?? "v1.2"),
    skill_count: skills.length,
  };
  const tools = {
    skill_check: "1.1.0",
    registry_validator: "1.0.0",
    registry_updater: "1.0.0",
    baseline_generator: TOOL_VERSION,
    baseline_guard: "2.0.0",
  };
  const content = { registry, skills, tools };
  const contentHash = createHash("sha256")
    .update(JSON.stringify(content, null, 0).replace(/\s+/g, ""))
    .digest("hex");
  return {
    baseline_version: "v2",
    freeze_time: new Date().toISOString(),
    content_hash: contentHash,
    registry: { ...registry, content_hash: contentHash },
    skills,
    tools,
  };
}

const USAGE = `baseline-generator v${TOOL_VERSION}

用法:
  baseline-generator --registry <registry.yaml> --schema <schema.yaml> [--out <dir>]

输出:
  registry-baseline-v2.json（写入 --out，默认当前目录）`;

function main(): void {
  const args = process.argv.slice(2);
  const opts: Record<string, string | boolean> = {};
  for (const a of args) {
    if (a === "--registry") opts.registry = args[args.indexOf(a) + 1];
    else if (a === "--schema") opts.schema = args[args.indexOf(a) + 1];
    else if (a === "--out") opts.out = args[args.indexOf(a) + 1];
    else if (a === "--version") opts.version = true;
    else if (a === "--help") opts.help = true;
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (opts.version) {
    console.log(TOOL_VERSION);
    process.exit(0);
  }
  if (typeof opts.registry !== "string" || typeof opts.schema !== "string") {
    console.error(USAGE);
    process.exit(2);
  }
  const reg = resolve(opts.registry);
  const schema = resolve(opts.schema);
  if (!existsSync(reg) || !existsSync(schema)) {
    console.error("错误: registry 或 schema 文件不存在");
    process.exit(2);
  }
  const baseline = generateBaseline(reg, schema);
  const outDir = typeof opts.out === "string" ? resolve(opts.out) : process.cwd();
  mkdirSync(outDir, { recursive: true });
  const p = join(outDir, "registry-baseline-v2.json");
  writeFileSync(p, JSON.stringify(baseline, null, 2));
  console.log(`baseline v2 已生成: ${p}`);
  console.log(`content_hash: ${baseline.content_hash.slice(0, 16)}...`);
  console.log(`skills: ${baseline.registry.skill_count}`);
}

main();
