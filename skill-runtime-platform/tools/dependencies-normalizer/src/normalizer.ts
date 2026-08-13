import { readFileSync, writeFileSync } from "node:fs";
import yaml from "js-yaml";

export const TOOL_VERSION = "1.0.0";

export interface NormalizedDeps {
  skills: string[];
  tools: string[];
  mcp: string[];
  external: string[];
}

export interface SkillResult {
  skill_id: string;
  name: string;
  current_format: string[];
  proposed: NormalizedDeps;
  ambiguous: string[];
  risk: "LOW" | "MEDIUM" | "HIGH";
  migration_priority: number;
}

export interface NormalizeResult {
  tool_version: string;
  generated_at: string;
  skills_total: number;
  risk_distribution: Record<string, number>;
  skills: SkillResult[];
  recommended_order: string[];
}

const SKILL_NAMES = new Set([
  "financial-data-validation",
  "financial-report-writing",
  "futures-market-analysis",
  "futures-hot-commodity-hunter",
  "commodity-long-short-panorama",
  "etf-trading-analyst",
  "macro-data-interpretation",
  "ftshare-mcp-tool-usage",
  "ict-analysis",
  "trading-coach",
  "smart-subtitle-processor",
  "final-video-checker",
  "crop-weather-monitor",
  "elnino-monitor",
  "agent-browser",
  "summarize",
  "find-skills",
  "self-improvement",
]);

const MCP_PATTERNS = [/FTShare/i, /MCP/];
const TOOL_PATTERNS = [/python/i, /whisper/i, /jieba/i, /pypinyin/i, /ffmpeg/i, /bash/i, /pandas/i, /node/i, /脚本/i];
const EXTERNAL_PATTERNS = [/数据源/, /API/, /CSV/, /后端/, /外部/, /知识/, /算法/, /Open-Meteo/i, /NOAA/i, /CPC/i, /inference\.sh/i];

export function classifyItem(item: string): { category: "skills" | "tools" | "mcp" | "external"; ambiguous: boolean } {
  const trimmed = item.trim();
  if (SKILL_NAMES.has(trimmed)) return { category: "skills", ambiguous: false };
  // 技能产物/别名：条目包含已知 Skill 名称（词边界）→ skills
  for (const name of SKILL_NAMES) {
    const re = new RegExp(`(^|[^a-z0-9-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9-]|$)`, "i");
    if (re.test(trimmed)) return { category: "skills", ambiguous: false };
  }
  if (MCP_PATTERNS.some((p) => p.test(item))) return { category: "mcp", ambiguous: false };
  if (TOOL_PATTERNS.some((p) => p.test(item))) return { category: "tools", ambiguous: false };
  if (EXTERNAL_PATTERNS.some((p) => p.test(item))) return { category: "external", ambiguous: false };
  return { category: "external", ambiguous: true };
}

export function normalizeDeps(deps: string[]): { deps: NormalizedDeps; ambiguous: string[] } {
  const out: NormalizedDeps = { skills: [], tools: [], mcp: [], external: [] };
  const ambiguous: string[] = [];
  for (const item of deps ?? []) {
    const { category, ambiguous: amb } = classifyItem(item);
    out[category].push(item.trim());
    if (amb) ambiguous.push(item);
  }
  return { deps: out, ambiguous };
}

export function analyzeRegistry(registryPath: string): NormalizeResult {
  const reg = yaml.load(readFileSync(registryPath, "utf8")) as any;
  const skills: SkillResult[] = [];
  const order: { id: string; priority: number }[] = [];

  for (const u of reg.user_skills ?? []) {
    const raw = Array.isArray(u.dependencies) ? u.dependencies.map((d: unknown) => String(d)) : [];
    const { deps, ambiguous } = normalizeDeps(raw);
    const itemCount = raw.length;
    const risk: "LOW" | "MEDIUM" | "HIGH" =
      ambiguous.length > 0 ? "HIGH" : itemCount >= 4 ? "MEDIUM" : "LOW";
    const priority = risk === "HIGH" ? 3 : risk === "MEDIUM" ? 2 : 1;
    skills.push({
      skill_id: u.skill_id,
      name: u.name,
      current_format: raw,
      proposed: deps,
      ambiguous,
      risk,
      migration_priority: priority,
    });
    order.push({ id: u.skill_id, priority });
  }

  order.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const riskDistribution: Record<string, number> = { LOW: 0, MEDIUM: 0, HIGH: 0 };
  for (const s of skills) riskDistribution[s.risk] += 1;

  return {
    tool_version: TOOL_VERSION,
    generated_at: new Date().toISOString(),
    skills_total: skills.length,
    risk_distribution: riskDistribution,
    skills,
    recommended_order: order.map((o) => o.id),
  };
}

export function writeNormalization(registryPath: string, jsonPath: string, mdPath: string): NormalizeResult {
  const res = analyzeRegistry(registryPath);
  writeFileSync(jsonPath, JSON.stringify(res, null, 2));
  writeFileSync(mdPath, renderMarkdown(res));
  return res;
}

function renderMarkdown(res: NormalizeResult): string {
  const lines: string[] = [
    "# DEPENDENCIES_NORMALIZATION_REPORT",
    "",
    `> 日期：${res.generated_at} | 工具：dependencies-normalizer v${res.tool_version}`,
    "",
    "## 1. 摘要",
    "",
    `- registry skill 总数：${res.skills_total}`,
    `- 风险分布：${JSON.stringify(res.risk_distribution)}`,
    "",
    "## 2. 推荐迁移顺序",
    "",
  ];
  res.recommended_order.forEach((id, i) => lines.push(`${i + 1}. ${id}`));
  lines.push("", "## 3. 逐 Skill 分类结果", "");
  for (const s of res.skills) {
    lines.push(`### ${s.skill_id}（${s.name}）`);
    lines.push("");
    lines.push(`- 当前格式（扁平数组，${s.current_format.length} 项）：\`${JSON.stringify(s.current_format)}\``);
    lines.push(`- 分类结果：skills=${JSON.stringify(s.proposed.skills)} tools=${JSON.stringify(s.proposed.tools)} mcp=${JSON.stringify(s.proposed.mcp)} external=${JSON.stringify(s.proposed.external)}`);
    lines.push(`- 歧义项：${s.ambiguous.length > 0 ? JSON.stringify(s.ambiguous) : "无"}`);
    lines.push(`- 风险：${s.risk}`);
    lines.push(`- 迁移优先级：${s.migration_priority}`);
    lines.push("");
  }
  lines.push("## 4. 约束", "", "- 本报告为只读分析，registry.yaml 未修改。", "- 实际迁移必须走 registry-updater plan → review → apply。", "");
  return lines.join("\n");
}
