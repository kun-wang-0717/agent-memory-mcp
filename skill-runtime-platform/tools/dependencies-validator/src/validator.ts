import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import yaml from "js-yaml";

export const TOOL_VERSION = "2.0.0";
export type Result = "PASS" | "WARN" | "BLOCK";

const PURPOSES = new Set([
  "data_acquisition",
  "data_processing",
  "quality_gate",
  "output_standardization",
  "market_data",
  "cross_validation",
  "reference",
  "runtime",
  "artifact_input",
  "upstream_skill",
]);

const FAILURE_POLICIES = new Set(["block", "warn", "skip"]);
const RUNTIMES = new Set(["python", "python3", "node", "bash"]);
const CATEGORIES = ["skills", "tools", "mcp", "external"] as const;
const CODE_SUBKEYS = ["scripts", "requirements", "external_code", "shared"] as const;

export interface ValidateInputs {
  dependenciesPath: string;
  registryPath: string;
  workflowsPath?: string;
}

export interface ValidationResult {
  tool_version: string;
  checked_at: string;
  result: Result;
  errors: string[];
  warnings: string[];
  skills_checked: number;
  checks: Record<string, string>;
}

interface RegistryIndex {
  names: Set<string>;
  ids: Set<string>;
  paths: Map<string, string>;
}

function loadRegistry(registryPath: string): RegistryIndex {
  const reg = yaml.load(readFileSync(registryPath, "utf8")) as any;
  const names = new Set<string>();
  const ids = new Set<string>();
  const paths = new Map<string, string>();
  for (const u of reg.user_skills ?? []) {
    names.add(u.name);
    ids.add(u.skill_id);
    if (typeof u.current_path === "string" && u.current_path.trim() !== "") {
      paths.set(u.skill_id, u.current_path);
    }
  }
  return { names, ids, paths };
}

// platform-governance 技能：<registry 同目录>/skills/ 下，不在 registry 中
function loadPlatformNames(registryPath: string): { names: Set<string>; ids: Set<string> } {
  const skillsDir = join(dirname(registryPath), "skills");
  const names = new Set<string>();
  const ids = new Set<string>();
  if (!existsSync(skillsDir)) return { names, ids };
  for (const dir of readdirSync(skillsDir)) {
    const yamlPath = join(skillsDir, dir, "skill.yaml");
    if (!existsSync(yamlPath)) continue;
    try {
      const data = yaml.load(readFileSync(yamlPath, "utf8")) as any;
      if (!data) continue;
      if (data.name) names.add(data.name);
      if (data.skill_id) ids.add(data.skill_id);
    } catch {
      /* 忽略 */
    }
  }
  return { names, ids };
}

function isRelPath(p: string): boolean {
  if (isAbsolute(p)) return false;
  return !p.split(/[\\/]/).includes("..");
}

export function validate(inputs: ValidateInputs): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const checks: Record<string, string> = {};

  const deps = yaml.load(readFileSync(inputs.dependenciesPath, "utf8")) as any;
  const { names, ids, paths } = loadRegistry(inputs.registryPath);
  let skillsChecked = 0;

  const checkCode = (entryKey: string, code: any, skillRoot?: string) => {
    if (!code || typeof code !== "object") {
      errors.push(`D1 ${entryKey}.code 必须为对象`);
      return;
    }
    for (const sub of CODE_SUBKEYS) {
      const v = code[sub];
      if (v === undefined) {
        warnings.push(`D1 ${entryKey}.code 缺少子类别 ${sub}（建议显式声明空数组）`);
        continue;
      }
      if (!Array.isArray(v)) {
        errors.push(`D1 ${entryKey}.code.${sub} 必须是数组`);
      }
    }
    for (const s of code.scripts ?? []) {
      if (!s || typeof s !== "object" || typeof s.path !== "string" || s.path.trim() === "") {
        errors.push(`D1 ${entryKey}.code.scripts 条目缺少 path`);
        continue;
      }
      if (s.purpose !== undefined && !PURPOSES.has(s.purpose)) {
        errors.push(`D1 ${entryKey}.code.scripts[${s.path}] purpose 非法: ${s.purpose}`);
      }
      if (s.runtime !== undefined && !RUNTIMES.has(s.runtime) && !isAbsolute(s.runtime)) {
        errors.push(`D1 ${entryKey}.code.scripts[${s.path}] runtime 非法: ${s.runtime}`);
      }
      if (s.required !== undefined && typeof s.required !== "boolean") {
        errors.push(`D3 ${entryKey}.code.scripts[${s.path}] required 必须是 boolean`);
      }
      if (s.deps !== undefined && !Array.isArray(s.deps)) {
        errors.push(`D1 ${entryKey}.code.scripts[${s.path}] deps 必须是数组`);
      }
      // D6 相对技能根 + 存在性
      if (!isRelPath(s.path)) {
        errors.push(`D6 ${entryKey}.code.scripts[${s.path}] 必须为相对技能根路径（禁止绝对路径 / .. 越界）`);
      } else if (skillRoot) {
        const abs = resolve(skillRoot, s.path);
        if (!existsSync(abs)) {
          errors.push(`D6 ${entryKey}.code.scripts[${s.path}] 文件不存在（期望 ${abs}）`);
        }
      }
    }
    for (const r of code.requirements ?? []) {
      if (typeof r !== "string" || r.trim() === "") {
        errors.push(`D1 ${entryKey}.code.requirements 条目必须为字符串`);
      }
    }
    for (const ec of code.external_code ?? []) {
      if (!ec || typeof ec !== "object" || typeof ec.id !== "string" || ec.id.trim() === "") {
        errors.push(`D1 ${entryKey}.code.external_code 条目缺少 id`);
        continue;
      }
      if (ec.purpose !== undefined && !PURPOSES.has(ec.purpose)) {
        errors.push(`D1 ${entryKey}.code.external_code[${ec.id}] purpose 非法: ${ec.purpose}`);
      }
      if (ec.required !== undefined && typeof ec.required !== "boolean") {
        errors.push(`D3 ${entryKey}.code.external_code[${ec.id}] required 必须是 boolean`);
      }
      if (ec.failure_policy !== undefined && !FAILURE_POLICIES.has(ec.failure_policy)) {
        errors.push(`D4 ${entryKey}.code.external_code[${ec.id}] failure_policy 非法: ${ec.failure_policy}`);
      }
      // D7 version pin（commit sha / tag）
      if (typeof ec.version !== "string" || ec.version.trim() === "") {
        errors.push(`D7 ${entryKey}.code.external_code[${ec.id}] version 必须 pin（commit sha / tag）`);
      }
    }
    for (const sh of code.shared ?? []) {
      if (!sh || typeof sh !== "object" || typeof sh.id !== "string" || sh.id.trim() === "") {
        errors.push(`D1 ${entryKey}.code.shared 条目缺少 id`);
      }
      if (sh.version !== undefined && (typeof sh.version !== "string" || sh.version.trim() === "")) {
        errors.push(`D7 ${entryKey}.code.shared[${sh.id}] version 必须 pin`);
      }
    }
  };

  const checkEntry = (entryKey: string, entry: { dependencies?: any }) => {
    const d = entry?.dependencies;
    if (!d || typeof d !== "object") {
      errors.push(`D1 ${entryKey} 缺少 dependencies 对象`);
      return;
    }
    for (const cat of CATEGORIES) {
      const list = d[cat];
      if (list === undefined) {
        warnings.push(`D1 ${entryKey} 缺少类别 ${cat}（建议显式声明空数组）`);
        continue;
      }
      if (!Array.isArray(list)) {
        errors.push(`D1 ${entryKey}.${cat} 必须是数组`);
        continue;
      }
      for (const item of list) {
        // D1 schema 合法
        if (!item || typeof item.id !== "string" || item.id.trim() === "") {
          errors.push(`D1 ${entryKey}.${cat} 条目缺少 id`);
          continue;
        }
        if (item.purpose !== undefined && !PURPOSES.has(item.purpose)) {
          errors.push(`D1 ${entryKey}.${cat}[${item.id}] purpose 非法: ${item.purpose}`);
        }
        // D3 required 有效
        if (item.required !== undefined && typeof item.required !== "boolean") {
          errors.push(`D3 ${entryKey}.${cat}[${item.id}] required 必须是 boolean`);
        }
        // D4 failure_policy 有效
        if (item.failure_policy !== undefined && !FAILURE_POLICIES.has(item.failure_policy)) {
          errors.push(`D4 ${entryKey}.${cat}[${item.id}] failure_policy 非法: ${item.failure_policy}`);
        }
        // gate 结构
        if (item.gate !== undefined && (typeof item.gate !== "object" || typeof item.gate.metric !== "string" || typeof item.gate.threshold !== "number")) {
          errors.push(`D1 ${entryKey}.${cat}[${item.id}] gate 必须是 {metric: string, threshold: number}`);
        }
        // D2 skill 引用存在
        if (cat === "skills") {
          if (!names.has(item.id) && !ids.has(item.id)) {
            errors.push(`D2 ${entryKey} 引用未知 skill: ${item.id}`);
          }
        }
      }
    }
    // code 段（v2 可选类别：对象，非数组）
    if (d.code !== undefined) {
      checkCode(entryKey, d.code, paths.get(entryKey));
    }
  };

  if (!deps || !deps.skills || typeof deps.skills !== "object") {
    errors.push("D1 dependencies-registry 缺少 skills 对象");
  } else {
    for (const [sid, entry] of Object.entries<{ dependencies?: any }>(deps.skills)) {
      skillsChecked += 1;
      checkEntry(sid, entry);
    }
  }

  // workflows 段（D1-D4 同规则；D2 引用校验）
  if (deps?.workflows && typeof deps.workflows === "object") {
    for (const [wfId, entry] of Object.entries<{ dependencies?: any }>(deps.workflows)) {
      checkEntry(`workflows.${wfId}`, entry);
    }
  }

  checks.D1 = errors.some((e) => e.startsWith("D1")) ? "BLOCK" : warnings.some((w) => w.startsWith("D1")) ? "WARN" : "PASS";
  checks.D2 = errors.some((e) => e.startsWith("D2")) ? "BLOCK" : "PASS";
  checks.D3 = errors.some((e) => e.startsWith("D3")) ? "BLOCK" : "PASS";
  checks.D4 = errors.some((e) => e.startsWith("D4")) ? "BLOCK" : "PASS";
  checks.D6 = errors.some((e) => e.startsWith("D6")) ? "BLOCK" : "PASS";
  checks.D7 = errors.some((e) => e.startsWith("D7")) ? "BLOCK" : "PASS";

  // D5 workflow 依赖可解析
  if (inputs.workflowsPath && existsSync(inputs.workflowsPath)) {
    const wfReg = yaml.load(readFileSync(inputs.workflowsPath, "utf8")) as any;
    const plat = loadPlatformNames(inputs.registryPath);
    const known = new Set([...names, ...ids, ...plat.names, ...plat.ids]);
    for (const wf of wfReg.workflows ?? []) {
      for (const step of wf.steps ?? []) {
        if (step.skill) {
          if (!known.has(step.skill)) {
            errors.push(`D5 ${wf.workflow_id} step 引用未知 skill: ${step.skill}`);
          }
        }
      }
    }
  }
  checks.D5 = errors.some((e) => e.startsWith("D5")) ? "BLOCK" : "PASS";

  const result: Result = errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS";
  return {
    tool_version: TOOL_VERSION,
    checked_at: new Date().toISOString(),
    result,
    errors,
    warnings,
    skills_checked: skillsChecked,
    checks,
  };
}

export function validateWithOutput(inputs: ValidateInputs, jsonPath: string): ValidationResult {
  const res = validate(inputs);
  writeFileSync(jsonPath, JSON.stringify(res, null, 2));
  return res;
}