import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import yaml from "js-yaml";

export const TOOL_VERSION = "1.0.0";

const REFERENCE_SKILLS = new Set([
  "financial-data-validation",
  "financial-report-writing",
  "ftshare-mcp-tool-usage",
  "macro-data-interpretation",
]);

export interface WorkflowDef {
  workflow_id: string;
  metadata?: { name?: string; agent_type?: string; risk_level?: string };
  trigger?: { intent?: string[] };
  steps?: { id?: string; skill?: string; tool?: string; required?: boolean }[];
}

export interface Candidate {
  skill_id: string;
  name: string;
  confidence: number;
  reason: string;
  workflow?: string;
}

export interface ResolveResult {
  tool_version: string;
  query: string;
  intent: string | null;
  workflow: string | null;
  agent_type: string | null;
  primary_skill: string | null;
  required_skills: string[];
  candidates: Candidate[];
  confidence: number;
  reason: string;
  fallback: boolean;
  match_level: "workflow" | "skill_trigger" | "map" | "description" | "fallback" | "error";
}

export interface RouterInputs {
  registryPath: string;
  workflowsPath: string;
  mapPath: string;
  rulesPath?: string;
  skillsDir?: string;
}

function charOverlap(a: string, b: string): number {
  const setA = new Set(a);
  const setB = new Set(b);
  let hit = 0;
  for (const ch of setA) if (setB.has(ch)) hit += 1;
  return hit / Math.max(setA.size, setB.size, 1);
}

function loadRegistry(registryPath: string): any[] {
  const reg = yaml.load(readFileSync(registryPath, "utf8")) as any;
  return reg.user_skills ?? [];
}

function loadWorkflows(workflowsPath: string): WorkflowDef[] {
  if (!existsSync(workflowsPath)) return [];
  const reg = yaml.load(readFileSync(workflowsPath, "utf8")) as any;
  return reg.workflows ?? [];
}

function loadMap(mapPath: string): Record<string, any> {
  if (!existsSync(mapPath)) return {};
  const map = yaml.load(readFileSync(mapPath, "utf8")) as any;
  return map.skills ?? {};
}

function workflowSkills(wf: WorkflowDef): string[] {
  return [...new Set((wf.steps ?? []).map((s) => s.skill).filter((s): s is string => Boolean(s)))];
}

function primarySkill(wf: WorkflowDef): string {
  const skills = workflowSkills(wf);
  const nonRef = skills.filter((s) => !REFERENCE_SKILLS.has(s));
  return nonRef[0] ?? skills[skills.length - 1] ?? "";
}

function triggerScore(query: string, intent: string): number {
  if (!query || !intent) return 0;
  const q = query.toLowerCase();
  const it = intent.toLowerCase();
  if (q.includes(it)) return 1.0;
  if (it.includes(q)) return 0.85;
  // 自然语言变体：intent 首/尾 token 均在 query 中出现（如 "创建XXX Skill" 命中 "创建Skill"）
  if (it.length >= 4) {
    const head = it.slice(0, 2);
    const tailLen = it.charCodeAt(it.length - 1) > 127 ? 2 : 4; // 中文意图取尾 2 字符，英文 token（Skill/Agent）取尾 4
    const tail = it.slice(-tailLen);
    if (q.includes(head) && q.includes(tail)) return 0.95;
  }
  const overlap = charOverlap(query, intent);
  return overlap >= 0.5 ? 0.4 : 0;
}

export function resolve(inputs: RouterInputs, query: string): ResolveResult {
  const q = (query ?? "").trim();
  if (!q) {
    return {
      tool_version: TOOL_VERSION,
      query,
      intent: null,
      workflow: null,
      agent_type: null,
      primary_skill: null,
      required_skills: [],
      candidates: [],
      confidence: 0,
      reason: "query 为空",
      fallback: true,
      match_level: "error",
    };
  }

  const skills = loadRegistry(inputs.registryPath);
  const workflows = loadWorkflows(inputs.workflowsPath);
  const map = loadMap(inputs.mapPath);
  const rules = loadRules(inputs.rulesPath);
  const byName = new Map(skills.map((s) => [s.name, s]));
  const byId = new Map(skills.map((s) => [s.skill_id, s]));
  // platform skills（skills/ 目录，不在 registry 中）
  const roots = [
    inputs.skillsDir ?? join(dirname(inputs.registryPath), "skills"),
    join(dirname(inputs.registryPath), "skill-library"),
  ];
  const plat = loadPlatformSkills(roots);
  for (const [k, v] of plat.byName) if (!byName.has(k)) byName.set(k, v);
  for (const [k, v] of plat.byId) if (!byId.has(k)) byId.set(k, v);

  // 1) Workflow trigger 匹配
  const wfScores: { wf: WorkflowDef; score: number; intent: string }[] = [];
  for (const wf of workflows) {
    let best = 0;
    let bestIntent = "";
    for (const intent of wf.trigger?.intent ?? []) {
      const sc = triggerScore(q, intent);
      if (sc > best) {
        best = sc;
        bestIntent = intent;
      }
    }
    if (best > 0) wfScores.push({ wf, score: best, intent: bestIntent });
  }
  wfScores.sort((a, b) => b.score - a.score);
  const topWf = wfScores[0];
  if (topWf && topWf.score >= 0.6) {
    const wf = topWf.wf;
    const required = workflowSkills(wf);
    const candidates: Candidate[] = required.map((name, i) => ({
      skill_id: byName.get(name)?.skill_id ?? name,
      name,
      confidence: Math.max(0.5, topWf.score - i * 0.05),
      reason: `workflow ${wf.workflow_id} step`,
      workflow: wf.workflow_id,
    }));
    return {
      tool_version: TOOL_VERSION,
      query: q,
      intent: wf.workflow_id,
      workflow: wf.workflow_id,
      agent_type: wf.metadata?.agent_type ?? null,
      primary_skill: primarySkill(wf),
      required_skills: required,
      candidates,
      confidence: topWf.score,
      reason: `Workflow trigger 匹配（intent: ${topWf.intent}）`,
      fallback: false,
      match_level: "workflow",
    };
  }

  // 2) skill_triggers 匹配（router-rules.yaml 技能级触发）
  const ruleScores: { name: string; score: number; intent: string }[] = [];
  for (const [skillName, triggers] of Object.entries<string[]>(rules.skill_triggers ?? {})) {
    if (!byName.has(skillName)) continue;
    let best = 0;
    let bestIntent = "";
    for (const t of triggers ?? []) {
      const sc = triggerScore(q, t);
      if (sc > best) {
        best = sc;
        bestIntent = t;
      }
    }
    if (best > 0) ruleScores.push({ name: skillName, score: best, intent: bestIntent });
  }
  ruleScores.sort((a, b) => b.score - a.score);
  const topRule = ruleScores[0];
  if (topRule && topRule.score >= 0.6) {
    const entry = byName.get(topRule.name);
    const sid = entry.skill_id;
    return {
      tool_version: TOOL_VERSION,
      query: q,
      intent: topRule.name,
      workflow: null,
      agent_type: map[sid]?.agent_binding?.agent_type ?? null,
      primary_skill: topRule.name,
      required_skills: [topRule.name],
      candidates: [{ skill_id: sid, name: topRule.name, confidence: topRule.score, reason: `skill_triggers 匹配（${topRule.intent}）` }],
      confidence: topRule.score,
      reason: `skill_triggers 匹配（intent: ${topRule.intent}）`,
      fallback: false,
      match_level: "skill_trigger",
    };
  }

  // 3) skill-agent-map 匹配（skill 名称）
  const nameCandidates: Candidate[] = [];
  for (const [sid, entry] of Object.entries<{ agent_binding?: any }>(map)) {
    const skill = byId.get(sid) ?? byName.get(sid);
    if (!skill) continue;
    const name = skill.name;
    let score = 0;
    if (q.includes(name)) score = 0.8;
    else if (name.includes(q)) score = 0.7;
    else if (charOverlap(q, name) >= 0.55) score = 0.45;
    if (score > 0) {
      nameCandidates.push({ skill_id: sid, name, confidence: score, reason: "skill-agent-map 名称匹配" });
    }
  }
  nameCandidates.sort((a, b) => b.confidence - a.confidence);
  if (nameCandidates[0] && nameCandidates[0].confidence >= 0.7) {
    const top = nameCandidates[0];
    return {
      tool_version: TOOL_VERSION,
      query: q,
      intent: top.name,
      workflow: null,
      agent_type: map[top.skill_id]?.agent_binding?.agent_type ?? null,
      primary_skill: top.name,
      required_skills: [top.name],
      candidates: nameCandidates.slice(0, 5),
      confidence: top.confidence,
      reason: "skill-agent-map 匹配（无 workflow）",
      fallback: false,
      match_level: "map",
    };
  }

  // 4) registry description 匹配
  const descCandidates: Candidate[] = [];
  for (const s of skills) {
    const desc = String(s.description ?? "");
    let score = 0;
    if (desc && q.length >= 2 && desc.includes(q)) score = 0.6;
    else if (desc && charOverlap(q, desc) >= 0.55) score = 0.35;
    if (score > 0) descCandidates.push({ skill_id: s.skill_id, name: s.name, confidence: score, reason: "registry description 匹配" });
  }
  descCandidates.sort((a, b) => b.confidence - a.confidence);
  if (descCandidates[0] && descCandidates[0].confidence >= 0.6) {
    const top = descCandidates[0];
    return {
      tool_version: TOOL_VERSION,
      query: q,
      intent: top.name,
      workflow: null,
      agent_type: map[top.skill_id]?.agent_binding?.agent_type ?? null,
      primary_skill: top.name,
      required_skills: [top.name],
      candidates: descCandidates.slice(0, 5),
      confidence: top.confidence,
      reason: "registry description 匹配",
      fallback: false,
      match_level: "description",
    };
  }

  // 5) fallback：候选列表，不自动执行
  const all: Candidate[] = [...nameCandidates, ...descCandidates];
  const merged = new Map<string, Candidate>();
  for (const c of all) {
    if (!merged.has(c.skill_id) || merged.get(c.skill_id)!.confidence < c.confidence) merged.set(c.skill_id, c);
  }
  const fallbackCandidates = [...merged.values()].sort((a, b) => b.confidence - a.confidence).slice(0, 5);
  return {
    tool_version: TOOL_VERSION,
    query: q,
    intent: null,
    workflow: null,
    agent_type: null,
    primary_skill: null,
    required_skills: [],
    candidates: fallbackCandidates,
    confidence: fallbackCandidates[0]?.confidence ?? 0,
    reason: fallbackCandidates.length > 0 ? "未命中 workflow/单技能，返回候选列表（不自动执行）" : "无匹配",
    fallback: true,
    match_level: "fallback",
  };
}

function loadRules(rulesPath?: string): { skill_triggers?: Record<string, string[]> } {
  if (!rulesPath || !existsSync(rulesPath)) return {};
  try {
    return yaml.load(readFileSync(rulesPath, "utf8")) as { skill_triggers?: Record<string, string[]> };
  } catch {
    return {};
  }
}

function loadPlatformSkills(skillsDirs: string[]): { byName: Map<string, any>; byId: Map<string, any> } {
  const byName = new Map<string, any>();
  const byId = new Map<string, any>();
  for (const skillsDir of skillsDirs) {
    if (!existsSync(skillsDir)) continue;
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
  }
  return { byName, byId };
}

export interface RuntimePlan {
  workflow_id: string;
  timestamp: string;
  query: string;
  intent: string | null;
  agent_type: string | null;
  skills_loaded: { skill_id: string; name: string; load_status: string; adapter_used: string }[];
  required_skills: string[];
  primary_skill: string | null;
  result: "PASS" | "WARN" | "BLOCK";
  reason: string;
}

export function plan(inputs: RouterInputs, query: string, runtimeDir: string, adaptersDir: string, runsDir: string): RuntimePlan {
  const res = resolve(inputs, query);
  const now = new Date().toISOString();
  const manifestPath = join(runtimeDir, "runtime-manifest.json");
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")) : { skills: [] };
  const manifestById = new Map((manifest.skills ?? []).map((s: any) => [s.skill_id, s]));
  const registry = loadRegistry(inputs.registryPath);
  const byName = new Map(registry.map((s) => [s.name, s]));

  const skillsLoaded: RuntimePlan["skills_loaded"] = [];
  const errors: string[] = [];
  for (const skillName of res.required_skills) {
    const entry = byName.get(skillName);
    const sid = entry?.skill_id ?? skillName;
    const m = manifestById.get(sid);
    const adapterUsed = join(adaptersDir, `${sid}.yaml`);
    const adapterExists = existsSync(adapterUsed);
    const skillPathOk = entry?.current_path ? existsSync(join(entry.current_path, "SKILL.md")) && existsSync(join(entry.current_path, "skill.yaml")) : false;
    const loadStatus = adapterExists && skillPathOk ? "LOADED" : adapterExists ? "WARN" : "MISSING";
    if (loadStatus !== "LOADED") errors.push(`${sid} 加载失败: ${loadStatus}`);
    skillsLoaded.push({
      skill_id: sid,
      name: skillName,
      load_status: loadStatus,
      adapter_used: adapterUsed,
    });
  }
  const result: "PASS" | "WARN" | "BLOCK" =
    res.match_level === "error" || res.fallback ? "BLOCK" : errors.length > 0 ? "BLOCK" : "PASS";

  mkdirSync(runsDir, { recursive: true });
  const ts = now.replace(/[:.]/g, "-");
  const plan: RuntimePlan = {
    workflow_id: res.workflow ?? res.intent ?? "none",
    timestamp: now,
    query,
    intent: res.intent,
    agent_type: res.agent_type,
    skills_loaded: skillsLoaded,
    required_skills: res.required_skills,
    primary_skill: res.primary_skill,
    result,
    reason: errors.length > 0 ? errors.join("; ") : `routed to ${res.workflow ?? "single skill"} (${res.match_level})`,
  };
  writeFileSync(join(runsDir, `${plan.workflow_id}-${ts}.json`), JSON.stringify(plan, null, 2));
  return plan;
}
