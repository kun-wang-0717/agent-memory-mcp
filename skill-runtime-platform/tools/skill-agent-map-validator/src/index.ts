#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import yaml from "js-yaml";

const TOOL_VERSION = "1.0.0";
const AGENT_TYPES = ["research-agent", "utility-agent", "media-agent", "automation-agent"];
const DEPLOY_STATUS = ["draft", "approved", "deployed", "disabled"];

const USAGE = `skill-agent-map-validator v${TOOL_VERSION}

用法:
  skill-agent-map-validator --map <skill-agent-map.yaml> --registry <registry.yaml> [--json]

检查: M1 skill_id 存在 / M2 无未知技能 / M3 agent_type 枚举 / M4 deployment_status 枚举
      / M5 risk_level 匹配 registry / M6 enabled=true 必须 approval_required=true
退出码: 0=PASS, 1=WARN, 2=BLOCK`;

function main(): void {
  const args = process.argv.slice(2);
  const opts: Record<string, string | boolean> = {};
  for (const a of args) {
    if (a === "--map") opts.map = args[args.indexOf(a) + 1];
    else if (a === "--registry") opts.registry = args[args.indexOf(a) + 1];
    else if (a === "--json") opts.json = true;
    else if (a === "--help") opts.help = true;
    else if (a === "--version") opts.version = true;
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (opts.version) {
    console.log(TOOL_VERSION);
    process.exit(0);
  }
  if (typeof opts.map !== "string" || typeof opts.registry !== "string") {
    console.error(USAGE);
    process.exit(2);
  }
  const map = yaml.load(readFileSync(resolve(opts.map), "utf8")) as any;
  const reg = yaml.load(readFileSync(resolve(opts.registry), "utf8")) as any;
  const regById = new Map<string, any>((reg.user_skills ?? []).map((u: any) => [u.skill_id, u]));
  const errors: string[] = [];
  const warnings: string[] = [];
  const checks: Record<string, string> = {};

  const skills = map.skills ?? {};
  const mapIds = new Set(Object.keys(skills));
  const regIds = new Set(regById.keys());

  // M1 / M2
  for (const id of mapIds) {
    if (!regById.has(id)) errors.push(`M1 skill_id 不存在于 registry: ${id}`);
  }
  for (const id of regIds) {
    if (!mapIds.has(id)) warnings.push(`M2 registry 技能未在 map 中: ${id}`);
  }
  checks["M1_M2"] = errors.length ? "BLOCK" : warnings.length ? "WARN" : "PASS";

  // M3 / M4 / M5 / M6
  for (const [id, entry] of Object.entries<any>(skills)) {
    const agentType: string | undefined = entry?.agent_binding?.agent_type;
    if (!agentType || !AGENT_TYPES.includes(agentType)) errors.push(`M3 agent_type 非法: ${id} -> ${agentType}`);
    const dep: string | undefined = entry?.adapter?.deployment_status;
    if (!dep || !DEPLOY_STATUS.includes(dep)) errors.push(`M4 deployment_status 非法: ${id} -> ${dep}`);
    const mapRisk: string | undefined = entry?.risk?.level;
    const regRisk: string | undefined = regById.get(id)?.quality_gate?.risk_level;
    if (mapRisk !== regRisk) errors.push(`M5 risk_level 不匹配 registry: ${id} map=${mapRisk} registry=${regRisk}`);
    if (entry?.agent_binding?.enabled === true && entry?.agent_binding?.approval_required !== true) {
      errors.push(`M6 enabled=true 但 approval_required!=true: ${id}`);
    }
  }
  checks["M3"] = Object.values<any>(skills).some((e) => !AGENT_TYPES.includes(e?.agent_binding?.agent_type)) ? "BLOCK" : "PASS";
  checks["M4"] = Object.values<any>(skills).some((e) => !DEPLOY_STATUS.includes(e?.adapter?.deployment_status)) ? "BLOCK" : "PASS";
  checks["M5"] = errors.some((e) => e.startsWith("M5")) ? "BLOCK" : "PASS";
  checks["M6"] = errors.some((e) => e.startsWith("M6")) ? "BLOCK" : "PASS";

  const result = errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS";
  const out = { tool_version: TOOL_VERSION, result, skills_mapped: mapIds.size, registry_skills: regIds.size, errors, warnings, checks };
  if (opts.json) {
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.log(`Result: ${result}`);
    console.log(`skills_mapped: ${mapIds.size} / registry: ${regIds.size}`);
    for (const e of errors) console.log(`  ERROR: ${e}`);
    for (const w of warnings) console.log(`  WARN: ${w}`);
  }
  process.exit(result === "PASS" ? 0 : result === "WARN" ? 1 : 2);
}

main();
