import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import yaml from "js-yaml";

export const TOOL_VERSION = "1.0.0";
export type Result = "PASS" | "WARN" | "BLOCK";

export interface SyncValidation {
  result: Result;
  errors: string[];
  warnings: string[];
  skills_ok: number;
  skills_total: number;
  checks: Record<string, string>;
}

export interface ManifestEntry {
  skill_id: string;
  name: string;
  agent_type: string;
  skill_path: string;
  adapter_hash: string;
  skill_hash: string;
  deployment_status: string;
  synced_at: string;
}

export interface Manifest {
  runtime_version: string;
  generated_at: string;
  skills: ManifestEntry[];
}

function sha256File(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}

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

export interface SyncInputs {
  registryPath: string;
  mapPath: string;
  adaptersDir: string;
  runtimeDir: string;
}

export function loadInputs(regPath: string, mapPath: string, adaptersDir: string): { reg: any; map: any } {
  const reg = yaml.load(readFileSync(regPath, "utf8")) as any;
  const map = yaml.load(readFileSync(mapPath, "utf8")) as any;
  return { reg, map };
}

export function validate(inputs: SyncInputs): SyncValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const checks: Record<string, string> = {};
  const { reg, map } = loadInputs(inputs.registryPath, inputs.mapPath, inputs.adaptersDir);
  const regById = new Map((reg.user_skills ?? []).map((u: any) => [u.skill_id, u]));
  const mapSkills = map.skills ?? {};
  let ok = 0;
  const total = regById.size;

  for (const u of reg.user_skills ?? []) {
    const sid = u.skill_id;
    // S1 adapter exists + skill_id in registry
    const ap = join(inputs.adaptersDir, `${sid}.yaml`);
    if (!existsSync(ap)) {
      errors.push(`S1 缺失 adapter: ${sid}`);
      checks[sid] = "BLOCK";
      continue;
    }
    const adapter = yaml.load(readFileSync(ap, "utf8")) as any;
    if (adapter.skill_id !== sid) errors.push(`S1 adapter.skill_id 不匹配: ${sid}`);
    // S2 adapter consistent with map
    const m = mapSkills[sid];
    if (!m) {
      errors.push(`S2 缺失 mapping: ${sid}`);
    } else if (adapter.agent_type !== m.agent_binding?.agent_type || adapter.enabled !== m.agent_binding?.enabled) {
      errors.push(`S2 adapter 与 mapping 不一致: ${sid}`);
    }
    // S3 skill path valid
    const root = u.current_path;
    if (!root || !existsSync(join(root, "SKILL.md")) || !existsSync(join(root, "skill.yaml"))) {
      errors.push(`S3 skill path 无效: ${sid}`);
    } else {
      ok += 1;
    }
    checks[sid] = "PASS";
  }
  // 额外技能（skill adapter 存在但 registry 无）
  // 仅统计含 skill_id 的 skill adapter；agent 能力探测文件（codex/claude/kun/qoder/generic 等）不属于 skill adapter
  for (const f of readdirSync(inputs.adaptersDir)) {
    if (f.endsWith(".yaml")) {
      const sid = f.replace(/\.yaml$/, "");
      if (!regById.has(sid)) {
        const raw = readFileSync(join(inputs.adaptersDir, f), "utf8");
        const parsed = (() => {
          try {
            return yaml.load(raw) as any;
          } catch {
            return null;
          }
        })();
        if (parsed && typeof parsed.skill_id === "string") {
          warnings.push(`adapter 无对应 registry: ${sid}`);
        }
      }
    }
  }
  checks["S1"] = errors.some((e) => e.startsWith("S1")) ? "BLOCK" : "PASS";
  checks["S2"] = errors.some((e) => e.startsWith("S2")) ? "BLOCK" : "PASS";
  checks["S3"] = errors.some((e) => e.startsWith("S3")) ? "BLOCK" : "PASS";
  checks["S4"] = "REQUIRES_MANIFEST";
  checks["S5"] = "REQUIRES_MANIFEST";

  // S4/S5 vs existing manifest
  const manifestPath = join(inputs.runtimeDir, "runtime-manifest.json");
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
    let hashChanged = 0;
    for (const u of reg.user_skills ?? []) {
      const sid = u.skill_id;
      const prev = manifest.skills.find((e) => e.skill_id === sid);
      const ap = join(inputs.adaptersDir, `${sid}.yaml`);
      if (prev && existsSync(ap)) {
        const cur = sha256File(ap);
        const skillHash = existsSync(u.current_path) ? dirHash(u.current_path) : "";
        if (prev.adapter_hash !== cur || prev.skill_hash !== skillHash) hashChanged += 1;
      }
    }
    checks["S4"] = hashChanged === 0 ? "PASS" : "CHANGED";
    checks["S5"] = "PASS";
    if (hashChanged > 0) warnings.push(`S4 ${hashChanged} 个技能 hash 变化（需重新 apply）`);
  }

  const result: Result = errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS";
  return { result, errors, warnings, skills_ok: ok, skills_total: total, checks };
}

export function buildManifest(inputs: SyncInputs, now: string): Manifest {
  const { reg, map } = loadInputs(inputs.registryPath, inputs.mapPath, inputs.adaptersDir);
  const mapSkills = map.skills ?? {};
  const skills: ManifestEntry[] = [];
  for (const u of reg.user_skills ?? []) {
    const sid = u.skill_id;
    const ap = join(inputs.adaptersDir, `${sid}.yaml`);
    const adapter = yaml.load(readFileSync(ap, "utf8")) as any;
    const m = mapSkills[sid];
    skills.push({
      skill_id: sid,
      name: u.name,
      agent_type: adapter.agent_type ?? m?.agent_binding?.agent_type ?? "unknown",
      skill_path: u.current_path,
      adapter_hash: sha256File(ap),
      skill_hash: dirHash(u.current_path),
      deployment_status: adapter.deployment_status ?? "draft",
      synced_at: now,
    });
  }
  return { runtime_version: TOOL_VERSION, generated_at: now, skills };
}

export function applySync(inputs: SyncInputs): Manifest {
  const now = new Date().toISOString();
  mkdirSync(join(inputs.runtimeDir, "agents"), { recursive: true });
  mkdirSync(join(inputs.runtimeDir, "adapters"), { recursive: true });
  const manifestPath = join(inputs.runtimeDir, "runtime-manifest.json");
  if (existsSync(manifestPath)) copyFileSync(manifestPath, manifestPath.replace(".json", ".bak.json"));

  const manifest = buildManifest(inputs, now);
  const { reg } = loadInputs(inputs.registryPath, inputs.mapPath, inputs.adaptersDir);
  for (const e of manifest.skills) {
    // agent loader record
    const agentDir = join(inputs.runtimeDir, "agents", e.agent_type);
    mkdirSync(agentDir, { recursive: true });
    writeFileSync(join(agentDir, `${e.skill_id}.yaml`), yaml.dump({
      skill_id: e.skill_id,
      name: e.name,
      skill_path: e.skill_path,
      agent_type: e.agent_type,
      deployment_status: e.deployment_status,
    }, { noRefs: true, lineWidth: 100 }));
    // adapter copy
    copyFileSync(join(inputs.adaptersDir, `${e.skill_id}.yaml`), join(inputs.runtimeDir, "adapters", `${e.skill_id}.yaml`));
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return manifest;
}

export function rollbackSync(runtimeDir: string): boolean {
  const m = join(runtimeDir, "runtime-manifest.json");
  const bak = m.replace(".json", ".bak.json");
  if (existsSync(bak)) {
    copyFileSync(bak, m);
    return true;
  }
  return false;
}

export function manifestEqual(a: Manifest, b: Manifest): boolean {
  if (a.skills.length !== b.skills.length) return false;
  return a.skills.every((ea, i) => {
    const eb = b.skills[i];
    return ea.skill_id === eb.skill_id && ea.adapter_hash === eb.adapter_hash && ea.skill_hash === eb.skill_hash && ea.agent_type === eb.agent_type;
  });
}
