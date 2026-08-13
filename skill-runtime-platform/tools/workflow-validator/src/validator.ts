import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import yaml from "js-yaml";

export const TOOL_VERSION = "1.1.0";
export type Result = "PASS" | "WARN" | "BLOCK";

// 标准/参考类技能：可出现在任意顺序位置（不强制依赖前置）
const REFERENCE_SKILLS = new Set([
  "financial-data-validation",
  "financial-report-writing",
  "ftshare-mcp-tool-usage",
  "macro-data-interpretation",
]);

export interface WorkflowStep {
  id?: string;
  skill?: string;
  tool?: string;
  required?: boolean;
  gate?: string;
  purpose?: string;
}

export interface Workflow {
  workflow_id: string;
  schema_version?: string;
  version?: string;
  description?: string;
  metadata?: { name?: string; agent_type?: string; risk_level?: string };
  agent_type?: string;
  trigger?: { intent?: string[] };
  steps: WorkflowStep[];
  quality_gate?: { metric?: string; threshold?: number };
  failure_policy?: string;
  failure_handling?: Record<string, string>;
}

export interface WorkflowCheck {
  workflow_id: string;
  result: Result;
  errors: string[];
  warnings: string[];
  steps: number;
  checks: Record<string, string>;
  steps_detail: { skill: string; skill_id?: string; adapter: string; w1: boolean; w2: boolean; tool?: string; tool_found?: boolean }[];
}

export interface RegistryCheck {
  tool_version: string;
  checked_at: string;
  result: Result;
  errors: string[];
  warnings: string[];
  workflows_checked: number;
  checks: Record<string, string>;
  workflows: WorkflowCheck[];
}

export interface ValidateInputs {
  registryPath: string;
  adaptersDir: string;
  workflowsDir: string;
}

function loadRegistry(registryPath: string): { byName: Map<string, any>; byId: Map<string, any> } {
  const reg = yaml.load(readFileSync(registryPath, "utf8")) as any;
  const byName = new Map<string, any>();
  const byId = new Map<string, any>();
  for (const u of reg.user_skills ?? []) {
    byName.set(u.name, u);
    byId.set(u.skill_id, u);
  }
  return { byName, byId };
}

// platform-governance 技能：存放于 <registry 同目录>/skills/，不在 registry 中，无 adapter（由平台直接执行）
function loadPlatformSkills(registryPath: string): { byName: Map<string, any>; byId: Map<string, any> } {
  const skillsDir = join(dirname(registryPath), "skills");
  const byName = new Map<string, any>();
  const byId = new Map<string, any>();
  if (!existsSync(skillsDir)) return { byName, byId };
  for (const dir of readdirSync(skillsDir)) {
    const yamlPath = join(skillsDir, dir, "skill.yaml");
    if (!existsSync(yamlPath)) continue;
    try {
      const data = yaml.load(readFileSync(yamlPath, "utf8")) as any;
      if (!data) continue;
      const entry = { ...data, skill_id: data.skill_id ?? dir, platform: true };
      if (data.name) byName.set(data.name, entry);
      if (entry.skill_id) byId.set(entry.skill_id, entry);
    } catch {
      /* 忽略解析失败 */
    }
  }
  return { byName, byId };
}

export function validateWorkflow(wf: Workflow, registryPath: string, adaptersDir: string): WorkflowCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const reg = loadRegistry(registryPath);
  const plat = loadPlatformSkills(registryPath);
  const byName = new Map([...reg.byName, ...plat.byName]);
  const byId = new Map([...reg.byId, ...plat.byId]);
  const platformBy = plat.byName;
  const platformById = plat.byId;
  const stepsDetail: WorkflowCheck["steps_detail"] = [];

  if (!wf.steps || wf.steps.length === 0) {
    errors.push("W3 workflow steps 为空");
  }

  const seen = new Set<string>();
  const stepIds = new Set<string>();
  for (const step of wf.steps ?? []) {
    if (!step || (typeof step.skill !== "string" && typeof step.tool !== "string")) {
      errors.push("W3 step 缺少 skill 或 tool 字段");
      continue;
    }
    // WR3: step id 唯一（文件级也检查）
    if (step.id) {
      if (stepIds.has(step.id)) errors.push(`W3 step id 重复: ${step.id}`);
      stepIds.add(step.id);
    }
    if (typeof step.tool === "string") {
      stepsDetail.push({ skill: "", adapter: "", w1: true, w2: true, tool: step.tool, tool_found: true });
      continue;
    }
    const skillName = step.skill!.trim();
    const entry = byName.get(skillName) ?? byId.get(skillName);
    // W1: skill 存在
    let w1 = false;
    let skillId = "";
    if (entry) {
      w1 = true;
      skillId = entry.skill_id;
    } else {
      errors.push(`W1 skill 不存在: ${skillName}`);
    }
    // W2: adapter 存在
    const adapterPath = join(adaptersDir, `${skillId}.yaml`);
    const isPlatform = platformBy.has(skillName) || platformById.has(skillId);
    const w2 = isPlatform ? true : skillId !== "" && existsSync(adapterPath);
    if (!w2) errors.push(`W2 adapter 不存在: ${skillName} (${skillId || "?"})`);
    // W3a: 顺序合法（步骤唯一）
    if (seen.has(skillName)) {
      warnings.push(`W3 重复步骤: ${skillName}`);
    }
    seen.add(skillName);
    stepsDetail.push({ skill: skillName, skill_id: skillId || undefined, adapter: adapterPath, w1, w2 });
  }

  // W3b: 依赖顺序建议（仅参考类技能豁免）
  const order = (wf.steps ?? []).map((s) => s.skill?.trim()).filter((s): s is string => Boolean(s));
  for (let i = 0; i < order.length; i++) {
    const entry = byName.get(order[i]) ?? byId.get(order[i]);
    const deps: string[] = Array.isArray(entry?.dependencies) ? entry.dependencies.map((d: unknown) => String(d)) : [];
    for (const dep of deps) {
      const depName = dep.replace(/ 产物$/, "").trim();
      if (REFERENCE_SKILLS.has(depName)) continue;
      if (byName.has(depName) || byId.has(depName)) {
        const depIdx = order.indexOf(depName);
        if (depIdx > i) {
          warnings.push(`W3 依赖顺序建议: ${order[i]} 依赖 ${depName}（位于其后 step ${depIdx + 1}，如为数据依赖请提前）`);
        }
      }
    }
  }

  const checks: Record<string, string> = {
    W1: errors.some((e) => e.startsWith("W1")) ? "BLOCK" : "PASS",
    W2: errors.some((e) => e.startsWith("W2")) ? "BLOCK" : "PASS",
    W3: errors.some((e) => e.startsWith("W3")) ? "BLOCK" : warnings.some((w) => w.startsWith("W3")) ? "WARN" : "PASS",
  };
  return {
    workflow_id: wf.workflow_id ?? "unknown",
    result: errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS",
    errors,
    warnings,
    steps: (wf.steps ?? []).length,
    checks,
    steps_detail: stepsDetail,
  };
}

export function validateWorkflows(inputs: ValidateInputs): WorkflowCheck[] {
  const files = readdirSync(inputs.workflowsDir).filter((f) => f.endsWith(".yaml")).sort();
  return files.map((f) => {
    const wf = yaml.load(readFileSync(join(inputs.workflowsDir, f), "utf8")) as Workflow;
    return validateWorkflow(wf, inputs.registryPath, inputs.adaptersDir);
  });
}

export function writeValidation(inputs: ValidateInputs, jsonPath: string): WorkflowCheck[] {
  const res = validateWorkflows(inputs);
  writeFileSync(jsonPath, JSON.stringify(res, null, 2));
  return res;
}

export function validateRegistry(inputs: ValidateInputs, registryFilePath: string): RegistryCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const checks: Record<string, string> = {};
  const { byName, byId } = loadRegistry(inputs.registryPath);
  const reg = yaml.load(readFileSync(registryFilePath, "utf8")) as any;
  const workflows = (reg.workflows ?? []) as Workflow[];
  const perWf: WorkflowCheck[] = workflows.map((wf) => validateWorkflow(wf, inputs.registryPath, inputs.adaptersDir));

  // WR1: workflow_id 唯一
  const ids = workflows.map((w) => w.workflow_id);
  const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupIds.length > 0) errors.push(`WR1 workflow_id 重复: ${[...new Set(dupIds)].join(", ")}`);

  // WR2: trigger.intent 非空
  for (const wf of workflows) {
    const intent = wf.trigger?.intent ?? [];
    if (intent.length === 0) errors.push(`WR2 ${wf.workflow_id} trigger.intent 为空`);
    // WR4: gate 格式有效
    for (const step of wf.steps ?? []) {
      if (step.gate !== undefined) {
        const g = String(step.gate);
        if (!/>=|<=|==|>=|>=/i.test(g) && !/^\d+(\.\d+)?$/.test(g.replace(/\s/g, ""))) {
          // 允许 "Metric >=90" 或 "metric: threshold" 形式；否则报警
          warnings.push(`WR4 ${wf.workflow_id}.${step.id} gate 格式需人工确认: ${g}`);
        }
      }
      // WR5: tool step 脚本存在
      if (step.tool) {
        const found = resolveTool(step.tool, wf, byName, byId, inputs.registryPath);
        if (!found) errors.push(`WR5 ${wf.workflow_id}.${step.id} tool 未找到: ${step.tool}`);
      }
    }
    // WR3: step id 唯一（已在 validateWorkflow 中检查，此处汇总）
  }

  checks.W1 = perWf.some((c) => c.checks.W1 === "BLOCK") ? "BLOCK" : "PASS";
  checks.W2 = perWf.some((c) => c.checks.W2 === "BLOCK") ? "BLOCK" : "PASS";
  checks.W3 = perWf.some((c) => c.checks.W3 === "BLOCK") ? "BLOCK" : perWf.some((c) => c.checks.W3 === "WARN") ? "WARN" : "PASS";
  checks.WR1 = errors.some((e) => e.startsWith("WR1")) ? "BLOCK" : "PASS";
  checks.WR2 = errors.some((e) => e.startsWith("WR2")) ? "BLOCK" : "PASS";
  checks.WR3 = perWf.some((c) => c.checks.W3 === "BLOCK") ? "BLOCK" : "PASS";
  checks.WR4 = warnings.some((w) => w.startsWith("WR4")) ? "WARN" : "PASS";
  checks.WR5 = errors.some((e) => e.startsWith("WR5")) ? "BLOCK" : "PASS";

  const anyBlock = errors.length > 0 || perWf.some((c) => c.result === "BLOCK");
  const anyWarn = warnings.length > 0 || perWf.some((c) => c.result === "WARN");
  const result: Result = anyBlock ? "BLOCK" : anyWarn ? "WARN" : "PASS";
  return {
    tool_version: TOOL_VERSION,
    checked_at: new Date().toISOString(),
    result,
    errors,
    warnings,
    workflows_checked: workflows.length,
    checks,
    workflows: perWf,
  };
}

function resolveTool(tool: string, wf: Workflow, byName: Map<string, any>, byId: Map<string, any>, registryPath: string): boolean {
  // 1) 绝对路径
  if (resolve(tool) === tool && existsSync(tool)) return true;
  // 2) 相对 registry 所在项目根
  if (existsSync(join(dirname(registryPath), tool))) return true;
  // 3) 相对当前工作目录（项目根）
  const root = process.cwd();
  if (existsSync(join(root, tool))) return true;
  // 4) 任一 workflow skill 的 current_path 下
  for (const step of wf.steps ?? []) {
    if (!step.skill) continue;
    const entry = byName.get(step.skill.trim()) ?? byId.get(step.skill.trim());
    if (entry?.current_path) {
      const p = join(entry.current_path, tool);
      if (existsSync(p)) return true;
    }
  }
  return false;
}

export function writeRegistryValidation(inputs: ValidateInputs, registryFilePath: string, jsonPath: string): RegistryCheck {
  const res = validateRegistry(inputs, registryFilePath);
  writeFileSync(jsonPath, JSON.stringify(res, null, 2));
  return res;
}
