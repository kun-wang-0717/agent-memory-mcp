import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import yaml from "js-yaml";

export const TOOL_VERSION = "1.0.0";
export type Result = "PASS" | "WARN" | "BLOCK";

export interface ManifestSkill {
  skill_id: string;
  name: string;
  agent_type: string;
  skill_path: string;
  adapter_hash: string;
  skill_hash: string;
  deployment_status: string;
  synced_at: string;
}

export interface RuntimeManifest {
  runtime_version: string;
  generated_at: string;
  skills: ManifestSkill[];
}

export interface LoadedSkill {
  skill_id: string;
  name: string;
  agent_type: string;
  skill_path: string;
  skill_md: boolean;
  skill_yaml: boolean;
  adapter_path: string;
  adapter_loaded: boolean;
  agent_record: boolean;
  adapter_hash: string;
  skill_hash: string;
  deployment_status: string;
  load_status: "LOADED" | "MISSING_SKILL" | "MISSING_ADAPTER" | "MISSING_AGENT_RECORD";
}

export interface LoadResult {
  tool_version: string;
  loaded_at: string;
  result: Result;
  errors: string[];
  warnings: string[];
  skills_total: number;
  skills_loaded: number;
  groups: Record<string, number>;
  expected_groups: Record<string, number>;
  skills: LoadedSkill[];
}

export interface LoadInputs {
  manifestPath: string;
  runtimeDir: string;
}

export const FULL_18_EXPECTED: Record<string, number> = {
  "research-agent": 9,
  "utility-agent": 6,
  "media-agent": 2,
  "automation-agent": 1,
};

function sha256File(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

export function loadRuntime(inputs: LoadInputs, expectedGroups: Record<string, number> = {}): LoadResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const manifest = JSON.parse(readFileSync(inputs.manifestPath, "utf8")) as RuntimeManifest;
  const groups: Record<string, number> = {};
  const skills: LoadedSkill[] = [];

  for (const s of manifest.skills) {
    const skillMd = existsSync(join(s.skill_path, "SKILL.md"));
    const skillYaml = existsSync(join(s.skill_path, "skill.yaml"));
    const adapterPath = join(inputs.runtimeDir, "adapters", `${s.skill_id}.yaml`);
    const adapterExists = existsSync(adapterPath);
    const agentRecord = existsSync(join(inputs.runtimeDir, "agents", s.agent_type, `${s.skill_id}.yaml`));

    let status: LoadedSkill["load_status"];
    if (!skillMd || !skillYaml) {
      status = "MISSING_SKILL";
      errors.push(`MISSING_SKILL: ${s.skill_id} (SKILL.md=${skillMd}, skill.yaml=${skillYaml})`);
    } else if (!adapterExists) {
      status = "MISSING_ADAPTER";
      errors.push(`MISSING_ADAPTER: ${s.skill_id}`);
    } else if (!agentRecord) {
      status = "MISSING_AGENT_RECORD";
      errors.push(`MISSING_AGENT_RECORD: ${s.skill_id} @ ${s.agent_type}`);
    } else {
      status = "LOADED";
    }

    let adapterHash = s.adapter_hash;
    if (adapterExists) {
      const cur = sha256File(adapterPath);
      if (cur !== s.adapter_hash) warnings.push(`S4 实时 adapter hash 与 manifest 不一致: ${s.skill_id}`);
      adapterHash = cur;
    }

    groups[s.agent_type] = (groups[s.agent_type] ?? 0) + 1;
    skills.push({
      skill_id: s.skill_id,
      name: s.name,
      agent_type: s.agent_type,
      skill_path: s.skill_path,
      skill_md: skillMd,
      skill_yaml: skillYaml,
      adapter_path: adapterPath,
      adapter_loaded: adapterExists,
      agent_record: agentRecord,
      adapter_hash: adapterHash,
      skill_hash: s.skill_hash,
      deployment_status: s.deployment_status,
      load_status: status,
    });
  }

  // 与预期分布核对（仅当调用方提供 expected 时）
  if (Object.keys(expectedGroups).length > 0) {
    for (const [type, expected] of Object.entries(expectedGroups)) {
      const actual = groups[type] ?? 0;
      if (actual !== expected) errors.push(`GROUP_MISMATCH: ${type} 期望 ${expected}，实际 ${actual}`);
    }
    for (const [type, count] of Object.entries(groups)) {
      if (!(type in expectedGroups)) errors.push(`UNKNOWN_GROUP: ${type} (${count})`);
    }
  }

  const loaded = skills.filter((s) => s.load_status === "LOADED").length;
  const result: Result = errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS";
  return {
    tool_version: TOOL_VERSION,
    loaded_at: new Date().toISOString(),
    result,
    errors,
    warnings,
    skills_total: skills.length,
    skills_loaded: loaded,
    groups,
    expected_groups: expectedGroups,
    skills,
  };
}

export function writeLoadedRuntime(inputs: LoadInputs, outputPath: string, expectedGroups: Record<string, number> = {}): LoadResult {
  const res = loadRuntime(inputs, expectedGroups);
  writeFileSync(outputPath, JSON.stringify(res, null, 2));
  return res;
}
