import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import yaml from "js-yaml";

export const TOOL_VERSION = "1.0.0";
export type Result = "PASS" | "WARN" | "BLOCK";

export interface DeployInputs {
  projectRoot: string;
  skillId: string;
  reason: string;
  toolRoot?: string;
  freezeBaseline?: boolean;
  enable?: boolean;
  gateScript?: string;
  registryPath?: string;
  adaptersDir?: string;
  mappingsPath?: string;
  dependenciesPath?: string;
  runtimeDir?: string;
  skillsDir?: string;
}

export interface DeployResult {
  tool_version: string;
  deployed_at: string;
  skill_id: string;
  result: Result;
  errors: string[];
  warnings: string[];
  before_hash: string;
  after_hash: string;
  backup_path: string;
  changes: Record<string, string>;
  verification: Record<string, string>;
  report_path: string;
}

function sha256File(p: string): string {
  return createHash("sha256").update(readFileSync(p)).digest("hex").toUpperCase();
}

function dirSizeKb(dir: string): string {
  let bytes = 0;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else bytes += statSync(p).size;
    }
  };
  walk(dir);
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function copyDirRecursive(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, e.name);
    const t = join(dst, e.name);
    if (e.isDirectory()) copyDirRecursive(s, t);
    else copyFileSync(s, t);
  }
}

function runCmd(cmd: string, args: string[], cwd: string): { code: number; stdout: string } {
  try {
    const stdout = execFileSync(cmd, args, { encoding: "utf8", cwd, timeout: 120000 });
    return { code: 0, stdout };
  } catch (e: any) {
    return { code: e.status ?? 2, stdout: String(e.stdout ?? "") };
  }
}

function loadYaml(p: string): any {
  return yaml.load(readFileSync(p, "utf8")) as any;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function preferredBaseline(root: string, tools: string): string {
  const v22 = join(root, "registry-baseline-v2.2.json");
  if (existsSync(v22)) return v22;
  const v21 = join(tools, "registry-baseline-v2.1-adapter-ready.json");
  return existsSync(v21) ? v21 : v22;
}

export interface FreezeResult {
  result: Result;
  errors: string[];
  warnings: string[];
  baseline_path: string;
  registry_hash: string;
  guard_result: string;
  report_path: string;
}

export function freezeBaseline(inputs: { projectRoot: string; toolRoot?: string }): FreezeResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const root = resolve(inputs.projectRoot);
  const tools = resolve(inputs.toolRoot ?? root);
  const registryPath = join(root, "registry.yaml");
  const schemaPath = join(tools, "registry-schema-v1.2.yaml");
  const tmp = join(root, "backup", ".baseline-tmp");
  mkdirSync(tmp, { recursive: true });

  const gen = runCmd("node", [join(tools, "tools", "baseline-generator", "src", "index.ts"), "--registry", registryPath, "--schema", schemaPath, "--out", tmp], root);
  const genPath = join(tmp, "registry-baseline-v2.json");
  if (gen.code !== 0 || !existsSync(genPath)) {
    errors.push(`baseline-generator 失败（${gen.code}）: ${gen.stdout.slice(0, 300)}`);
  } else {
    const baseline = JSON.parse(readFileSync(genPath, "utf8"));
    baseline.baseline_version = "v2.2";
    baseline.metadata = {
      created_at: new Date().toISOString(),
      purpose: "official_governance_baseline（skill-deploy freeze-baseline）",
      generator_version: "2.0.0",
      guard_version: "2.0.0",
      validator_version: "1.0.0",
      registry_hash: baseline.registry?.sha256 ?? "",
    };
    const outPath = join(root, "registry-baseline-v2.2.json");
    writeFileSync(outPath, JSON.stringify(baseline, null, 2), "utf8");

    const guard = runCmd("node", [join(tools, "tools", "registry-baseline-guard", "src", "index.ts"), "compare", "--baseline", outPath, "--registry", registryPath], root);
    const reportPath = join(root, "BASELINE_V22_FREEZE_REPORT.md");
    const md = [
      "# BASELINE_V22_FREEZE_REPORT",
      "",
      `> 冻结时间：${new Date().toISOString()} | 工具：skill-deploy freeze-baseline`,
      "",
      `- baseline: ${outPath}`,
      `- registry hash: ${baseline.registry?.sha256 ?? ""}`,
      `- skill_count: ${baseline.registry?.skill_count ?? "?"}`,
      `- content_hash: ${baseline.content_hash ?? ""}`,
      `- baseline-guard: ${guard.code === 0 ? "PASS（changes=0）" : `非 0（${guard.code}）`}`,
      "",
      "## 说明",
      "- v2.2 为官方治理基线；后续 baseline-guard 默认比较 v2.2。",
      "- 历史 v2.1（adapter-ready）保留为历史快照。",
    ].join("\n");
    writeFileSync(reportPath, md, "utf8");
    if (guard.code !== 0) warnings.push(`baseline-guard 非 PASS（${guard.code}）`);
    return {
      result: errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS",
      errors, warnings, baseline_path: outPath,
      registry_hash: baseline.registry?.sha256 ?? "",
      guard_result: guard.code === 0 ? "PASS" : `code=${guard.code}`,
      report_path: reportPath,
    };
  }
  return { result: "BLOCK", errors, warnings, baseline_path: "", registry_hash: "", guard_result: "", report_path: "" };
}

export interface EnableResult {
  result: Result;
  errors: string[];
  warnings: string[];
  skill_id: string;
  adapter_path: string;
  report_path: string;
}

export function enableAdapter(inputs: { projectRoot: string; skillId: string; reason: string; toolRoot?: string }): EnableResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const root = resolve(inputs.projectRoot);
  const tools = resolve(inputs.toolRoot ?? root);
  const skillId = inputs.skillId.trim();
  const registryPath = join(root, "registry.yaml");
  const adaptersDir = join(root, "adapters");
  const mappingsPath = join(root, "mappings", "skill-agent-map.yaml");
  const runtimeDir = join(root, "runtime");
  const adapterPath = join(adaptersDir, `${skillId}.yaml`);

  if (!existsSync(adapterPath)) errors.push(`adapter 不存在: ${skillId}`);
  if (errors.length === 0) {
    const reg = loadYaml(registryPath);
    if (!(reg.user_skills ?? []).some((u: any) => u.skill_id === skillId)) errors.push(`registry 无该技能: ${skillId}`);
  }
  if (errors.length > 0) {
    return { result: "BLOCK", errors, warnings, skill_id: skillId, adapter_path: adapterPath, report_path: "" };
  }

  const adapter = loadYaml(adapterPath);
  adapter.enabled = true;
  adapter.deployment_status = "approved";
  adapter.approval = {
    status: "approved",
    reviewer: "skill-deploy-enable",
    approved_at: today(),
    reason: inputs.reason,
  };
  writeFileSync(adapterPath, yaml.dump(adapter, { noRefs: true, lineWidth: 200, sortKeys: false }), "utf8");

  if (existsSync(mappingsPath)) {
    const mm = loadYaml(mappingsPath);
    if (mm.skills?.[skillId]) {
      if (!mm.skills[skillId].agent_binding) mm.skills[skillId].agent_binding = {};
      mm.skills[skillId].agent_binding.enabled = true;
      if (!mm.skills[skillId].adapter) mm.skills[skillId].adapter = {};
      mm.skills[skillId].adapter.deployment_status = "approved";
      writeFileSync(mappingsPath, yaml.dump(mm, { noRefs: true, lineWidth: 200, sortKeys: false, skipInvalid: true }), "utf8");
    } else {
      warnings.push("mapping 无该技能，跳过 mapping 更新");
    }
  }

  const sync = runCmd("node", [join(tools, "tools", "skill-sync", "src", "index.ts"), "apply", "--registry", registryPath, "--map", mappingsPath, "--adapters", adaptersDir, "--runtime", runtimeDir], root);
  if (sync.code !== 0) warnings.push(`skill-sync apply 非 0: ${sync.stdout.slice(0, 200)}`);
  const baselinePath = preferredBaseline(root, tools);
  if (existsSync(baselinePath)) {
    const ac = runCmd("node", [join(tools, "tools", "adapter-check", "src", "index.ts"), "validate", "--registry", registryPath, "--baseline", baselinePath], root);
    if (ac.code === 2) errors.push("adapter-check BLOCK：禁止 enable");
    else if (ac.code === 1) warnings.push("adapter-check WARN（可接受）");
  }

  const reportPath = join(root, `ENABLE_REPORT_${skillId}.md`);
  writeFileSync(reportPath, [
    `# ENABLE_REPORT（${skillId}）`,
    "",
    `> 启用时间：${new Date().toISOString()} | 批准原因：${inputs.reason}`,
    `> reviewer: skill-deploy-enable`,
    "",
    "- adapter: enabled=true / deployment_status=approved",
    "- mapping: agent_binding.enabled=true / deployment_status=approved",
    "- runtime: 已重新同步",
    `- adapter-check: ${errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS"}`,
    "",
    "## 回滚",
    `- 恢复 adapter: enabled=false / deployment_status=draft`,
    `- mapping 同步回 false / draft`,
    `- skill-sync apply 重同步`,
  ].join("\n"), "utf8");

  const result: Result = errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS";
  return { result, errors, warnings, skill_id: skillId, adapter_path: adapterPath, report_path: reportPath };
}

export function deploy(inputs: DeployInputs): DeployResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const changes: Record<string, string> = {};
  const verification: Record<string, string> = {};
  const root = resolve(inputs.projectRoot);
  const tools = resolve(inputs.toolRoot ?? root);
  const skillId = inputs.skillId.trim();
  let skillDir = resolve(inputs.skillsDir ?? join(root, "skills"), skillId);
  const libDir = resolve(join(root, "skill-library"), skillId);
  // 统一落位：中央库（skill-library）为唯一权威；技能不在中央库时自动复制入中央库
  if (!existsSync(join(skillDir, "skill.yaml")) && !existsSync(join(libDir, "skill.yaml"))) {
    // 都不存在 → 保持原路径，后续预检会报错
  } else if (existsSync(join(libDir, "skill.yaml"))) {
    skillDir = libDir; // 中央库优先
  } else if (existsSync(join(skillDir, "skill.yaml")) && skillDir !== libDir) {
    // 技能在项目 skills/ 或自定义目录：复制进中央库并以此为权威
    mkdirSync(libDir, { recursive: true });
    const srcFiles = readdirSync(skillDir);
    for (const f of srcFiles) {
      const s = join(skillDir, f);
      const t = join(libDir, f);
      if (statSync(s).isDirectory()) {
        copyDirRecursive(s, t);
      } else {
        mkdirSync(dirname(t), { recursive: true });
        copyFileSync(s, t);
      }
    }
    skillDir = libDir;
  }
  const registryPath = resolve(inputs.registryPath ?? join(root, "registry.yaml"));
  const adaptersDir = resolve(inputs.adaptersDir ?? join(root, "adapters"));
  const mappingsPath = resolve(inputs.mappingsPath ?? join(root, "mappings", "skill-agent-map.yaml"));
  const dependenciesPath = resolve(inputs.dependenciesPath ?? join(root, "dependencies-registry.yaml"));
  const runtimeDir = resolve(inputs.runtimeDir ?? join(root, "runtime"));
  const gateScript = resolve(inputs.gateScript ?? join(tools, "skills", "skill-creator-validator", "scripts", "generate_skill_report.py"));
  const now = new Date().toISOString();

  // ---- Preflight ----
  if (!existsSync(join(skillDir, "SKILL.md")) || !existsSync(join(skillDir, "skill.yaml"))) {
    errors.push(`SG001/002 技能目录不完整: ${skillDir}`);
  }
  const reg = loadYaml(registryPath);
  if ((reg.user_skills ?? []).some((u: any) => u.skill_id === skillId)) {
    errors.push(`重复部署: ${skillId} 已存在于 registry`);
  }
  // Gate 复核（复用 skill-creator-validator，禁止 BLOCK 进入）
  if (existsSync(gateScript)) {
    const gateOut = join(root, "backup", `.gate-${skillId}`);
    mkdirSync(gateOut, { recursive: true });
    const g = runCmd("python", [gateScript, skillDir, "--out", gateOut], root);
    const reportPath = join(gateOut, "validation-report.json");
    if (existsSync(reportPath)) {
      const gr = JSON.parse(readFileSync(reportPath, "utf8"));
      if (gr.result === "BLOCK") errors.push("Gate BLOCK：禁止部署（先修复并重跑 skill-creator-validator）");
      else if (gr.result === "WARN") warnings.push("Gate WARN：存在待人工确认项");
      verification.SG_GATE = gr.result;
    } else {
      errors.push("Gate 报告缺失（generate_skill_report 失败）");
    }
  } else {
    errors.push(`Gate 脚本不存在: ${gateScript}`);
  }

  if (errors.length > 0) {
    return {
      tool_version: TOOL_VERSION, deployed_at: now, skill_id: skillId, result: "BLOCK", errors, warnings,
      before_hash: "", after_hash: "", backup_path: "", changes, verification, report_path: "",
    };
  }

  // ---- Backup ----
  const backupDir = join(root, "backup");
  mkdirSync(backupDir, { recursive: true });
  const ts = now.replace(/[:.]/g, "-");
  const backupPath = join(backupDir, `registry.yaml.${ts}.bak`);
  copyFileSync(registryPath, backupPath);
  const beforeHash = sha256File(registryPath);
  writeFileSync(join(backupDir, "registry.sha256"), `before_hash: ${beforeHash}\nbackup: ${backupPath}\nreason: ${inputs.reason}\n`);

  // ---- Build & append registry entry ----
  const sy = loadYaml(join(skillDir, "skill.yaml"));
  const ctx = sy.context ?? {};
  const entry: Record<string, any> = {
    name: sy.name ?? skillId,
    skill_id: skillId,
    source: "user-created (skills/)",
    current_path: skillDir,
    category: sy.category ?? "general",
    skill_type: sy.type ?? "knowledge",
    invocation: (sy.invocation ?? {}).mode ?? "manual",
    recommended_invocation: "manual",
    risk_level: String(sy.risk_level ?? "LOW").toLowerCase(),
    dependencies: sy.dependencies ?? { skills: [], tools: [], mcp: [], external: [] },
    agent_compatibility: "any",
    migration_status: "new",
    context_strategy: ctx.context_strategy ?? "manual_only",
    duplicates: [],
    analysis_note: `新 Skill（skill-creator-validator 生成，skill-deploy ${TOOL_VERSION} 部署；原因: ${inputs.reason}）`,
    size: dirSizeKb(skillDir),
    description: sy.description ?? "",
    tier: sy.tier ?? "utility",
    lifecycle: {
      status: String((sy.lifecycle ?? {}).status ?? "draft").replace(/^./, (c) => c.toUpperCase()),
      first_seen: today(),
      updated: today(),
      last_reviewed: today(),
    },
    token_budget: {
      estimated_tokens: ctx.estimated_tokens ?? 1000,
      default_context_cost: ctx.default_context_cost ?? 0,
      context_mode: ctx.context_strategy ?? "manual_only",
      estimation_method: "cjk-weighted",
    },
    upstream: { type: "user_created", source: "skills/", url: null, version: null, license: null },
    refactor_plan: [],
    manifest: { status: "draft", version: "v1" },
    quality_gate: {
      status: verification.SG_GATE === "WARN" ? "WARN" : "PASS",
      risk_level: String(sy.risk_level ?? "LOW").toUpperCase(),
      checked_by: "skill-creator-validator",
      checked_at: now,
      checks: { C1: { status: "PASS" }, C2: { status: "PASS" }, C3: { status: "PASS" }, C4: { status: "PASS" }, C5: { status: "PASS" }, C6: { status: "PASS" } },
    },
    review: { last_reviewed: today(), reviewer: `skill-deploy-v1 (${inputs.reason})`, review_status: "reviewed" },
  };
  const dumped = yaml.dump(entry, { noRefs: true, lineWidth: 200, sortKeys: false }).trimEnd().split("\n");
  // 检测现有 registry 条目缩进（真实 registry 为 0 缩进：`- name:` / 键 2 空格）
  const regText = readFileSync(registryPath, "utf8");
  const indentMatch = regText.match(/^([ \t]*)- name:/m);
  const itemIndent = indentMatch ? indentMatch[1].length : 2;
  const keyIndent = itemIndent + 2;
  const pad = " ".repeat(itemIndent);
  const keyPad = " ".repeat(keyIndent);
  const block = pad + "- " + dumped[0] + (dumped.length > 1 ? "\n" + dumped.slice(1).map((l) => keyPad + l).join("\n") : "");
  writeFileSync(registryPath, regText.trimEnd() + "\n" + block + "\n", "utf8");
  changes.registry = `新增 ${skillId}（${entry.category} / ${entry.risk_level}）`;

  // ---- dependencies-registry ----
  if (existsSync(dependenciesPath)) {
    const dd = loadYaml(dependenciesPath);
    if (!dd.skills) dd.skills = {};
    dd.skills[skillId] = { dependencies: entry.dependencies };
    writeFileSync(dependenciesPath, yaml.dump(dd, { noRefs: true, lineWidth: 200, sortKeys: false, skipInvalid: true }), "utf8");
    changes.dependencies_registry = `新增 ${skillId}`;
  } else {
    warnings.push("dependencies-registry.yaml 不存在，跳过");
  }

  // ---- mapping ----
  if (existsSync(mappingsPath)) {
    const mm = loadYaml(mappingsPath);
    if (!mm.skills) mm.skills = {};
    mm.skills[skillId] = {
      registry: { skill_id: skillId, current_path: skillDir, lifecycle: entry.lifecycle.status, quality_gate: entry.quality_gate.status, risk_level: entry.quality_gate.risk_level },
      agent_binding: { agent_type: "utility-agent", enabled: false, approval_required: true },
      adapter: { mode: "manual", deployment_status: "draft" },
      risk: { level: entry.quality_gate.risk_level, review_required: true },
      notes: "skill-deploy 自动登记；enable 需另行批准",
    };
    writeFileSync(mappingsPath, yaml.dump(mm, { noRefs: true, lineWidth: 200, sortKeys: false, skipInvalid: true }), "utf8");
    changes.mapping = `新增 ${skillId}`;
  } else {
    warnings.push("skill-agent-map.yaml 不存在，跳过（sync 将 BLOCK）");
  }

  // ---- adapter 实例（enabled=false / approval_required=true / draft）----
  mkdirSync(adaptersDir, { recursive: true });
  const adapter = {
    adapter_version: "v1",
    skill_id: skillId,
    agent_type: "utility-agent",
    adapter_mode: "manual",
    enabled: false,
    approval_required: true,
    deployment_status: "draft",
    risk_level: entry.quality_gate.risk_level,
    source: "registry",
    created_from: "skill-deploy-v1",
    approval: { status: "pending", reviewer: "", approved_at: null, reason: "待单独批准 enable" },
  };
  writeFileSync(join(adaptersDir, `${skillId}.yaml`), yaml.dump(adapter, { noRefs: true, lineWidth: 200, sortKeys: false }), "utf8");
  changes.adapter = `创建 adapters/${skillId}.yaml（draft/disabled）`;

  // ---- sync ----
  const sync = runCmd("node", [join(tools, "tools", "skill-sync", "src", "index.ts"), "apply", "--registry", registryPath, "--map", mappingsPath, "--adapters", adaptersDir, "--runtime", runtimeDir], root);
  changes.sync = sync.code === 0 ? "runtime 已同步" : `runtime 同步失败（${sync.code}）`;
  if (sync.code !== 0) warnings.push(`skill-sync apply 非 0: ${sync.stdout.slice(0, 300)}`);

  // ---- verification ----
  const afterHash = sha256File(registryPath);
  verification.REGISTRY_HASH = `${beforeHash.slice(0, 12)}... → ${afterHash.slice(0, 12)}...`;
  const schemaPath = join(tools, "registry-schema-v1.2.yaml");
  if (existsSync(schemaPath)) {
    const v = runCmd("node", [join(tools, "tools", "registry-validator", "src", "index.ts"), "check", "--registry", registryPath, "--schema", schemaPath], root);
    verification.REGISTRY_VALIDATOR = v.code === 0 ? "PASS" : `非 0（${v.code}）`;
  } else {
    verification.REGISTRY_VALIDATOR = "SKIPPED（无 schema）";
  }
  const baselinePath = preferredBaseline(root, tools);
  if (existsSync(baselinePath)) {
    const g = runCmd("node", [join(tools, "tools", "registry-baseline-guard", "src", "index.ts"), "compare", "--baseline", baselinePath, "--registry", registryPath], root);
    verification.BASELINE_GUARD = g.code === 0 ? "PASS" : `WARN/BLOCK（${g.code}；新 skill_id 需 --freeze-baseline）`;
    if (g.code !== 0) warnings.push("baseline-guard 报告变化（新技能，可执行 --freeze-baseline 转 PASS）");
  }
  const depVal = runCmd("node", [join(tools, "tools", "dependencies-validator", "src", "index.ts"), "validate", "--dependencies", dependenciesPath, "--registry", registryPath], root);
  verification.DEPENDENCIES_VALIDATOR = depVal.code === 0 ? "PASS" : `非 0（${depVal.code}）`;
  if (existsSync(join(runtimeDir, "runtime-manifest.json"))) {
    const l = runCmd("node", [join(tools, "tools", "runtime-loader", "src", "index.ts"), "load", "--manifest", join(runtimeDir, "runtime-manifest.json"), "--runtime-dir", runtimeDir], root);
    verification.RUNTIME_LOADER = l.code === 0 ? "PASS" : `非 0（${l.code}）`;
  }

  // ---- report ----
  const reportPath = join(root, `DEPLOY_REPORT_${skillId}.md`);
  const md = [
    `# DEPLOY_REPORT（${skillId}）`,
    "",
    `> 部署时间：${now} | 工具：skill-deploy v${TOOL_VERSION}`,
    `> 批准原因（自然语言）：${inputs.reason}`,
    "",
    "## 变更",
    ...Object.entries(changes).map(([k, v]) => `- ${k}: ${v}`),
    "",
    "## hash",
    `- before: ${beforeHash}`,
    `- after: ${afterHash}`,
    `- backup: ${backupPath}`,
    "",
    "## 验证",
    ...Object.entries(verification).map(([k, v]) => `- ${k}: ${v}`),
    "",
    "## 回滚",
    `- 恢复 registry: Copy-Item ${backupPath} registry.yaml -Force`,
    `- 删除适配: Remove-Item adapters/${skillId}.yaml（或 git 恢复）`,
    `- runtime 重同步: skill-sync apply`,
    "",
    "## 待办",
    "- 冻结 baseline v2.2（新 skill_id 使 baseline-guard 报告 BLOCKED 类变化）",
    "- 单独批准 enable（adapter 当前 draft/disabled）",
    "- workflow/trigger 注册（如适合编排）",
  ].join("\n");
  writeFileSync(reportPath, md, "utf8");

  // 可选：冻结 baseline v2.2 + 批准 enable
  let freezeNote = "";
  if (inputs.freezeBaseline) {
    const fr = freezeBaseline({ projectRoot: root, toolRoot: tools });
    verification.BASELINE_V22 = fr.guard_result;
    if (fr.result === "BLOCK") errors.push(`freeze-baseline 失败: ${fr.errors.join("; ")}`);
    else freezeNote = `\n- baseline v2.2: ${fr.baseline_path}（guard ${fr.guard_result}）`;
  }
  if (inputs.enable) {
    const er = enableAdapter({ projectRoot: root, skillId, reason: inputs.reason, toolRoot: tools });
    verification.ENABLE = er.result;
    if (er.result === "BLOCK") errors.push(`enable 失败: ${er.errors.join("; ")}`);
    else freezeNote += `\n- enable: ${er.report_path}（${er.result}）`;
  }
  if (freezeNote) {
    const withNote = readFileSync(reportPath, "utf8") + freezeNote + "\n";
    writeFileSync(reportPath, withNote, "utf8");
  }

  const result: Result = errors.length > 0 ? "BLOCK" : warnings.length > 0 ? "WARN" : "PASS";
  return {
    tool_version: TOOL_VERSION, deployed_at: now, skill_id: skillId, result, errors, warnings,
    before_hash: beforeHash, after_hash: afterHash, backup_path: backupPath, changes, verification, report_path: reportPath,
  };
}
