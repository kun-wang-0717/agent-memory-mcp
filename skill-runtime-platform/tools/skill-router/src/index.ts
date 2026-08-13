#!/usr/bin/env node
import { resolve } from "node:path";
import { join } from "node:path";
import { resolve as resolveRoute, plan, TOOL_VERSION, type ResolveResult, type RuntimePlan, type RouterInputs } from "./router.ts";

const USAGE = `skill-router v${TOOL_VERSION}

用法:
  skill-router resolve --query "<用户自然语言>" [--registry <registry.yaml>] [--workflows <workflow-registry.yaml>] [--map <skill-agent-map.yaml>] [--rules <router-rules.yaml>] [--json]
  skill-router plan --query "<用户自然语言>" [--runtime <runtime>] [--adapters <adapters>] [--runs <runtime/workflow-runs>] [--registry ...] [--workflows ...] [--map ...] [--rules ...]

优先级: 1) Workflow trigger → 2) skill_triggers → 3) skill-agent-map → 4) registry description → 5) fallback 候选
退出码: 0=匹配成功, 1=WARN, 2=BLOCK/error`;

function defaults(): RouterInputs {
  const root = process.cwd();
  return {
    registryPath: resolve(join(root, "registry.yaml")),
    workflowsPath: resolve(join(root, "workflow-registry.yaml")),
    mapPath: resolve(join(root, "mappings", "skill-agent-map.yaml")),
    rulesPath: resolve(join(root, "router-rules.yaml")),
  };
}

function main(): void {
  const args = process.argv.slice(2);
  const opts: Record<string, string> = {};
  let cmd = "";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--query") opts.query = args[i + 1];
    else if (args[i] === "--registry") opts.registry = args[i + 1];
    else if (args[i] === "--workflows") opts.workflows = args[i + 1];
    else if (args[i] === "--map") opts.map = args[i + 1];
    else if (args[i] === "--rules") opts.rules = args[i + 1];
    else if (args[i] === "--runtime") opts.runtime = args[i + 1];
    else if (args[i] === "--adapters") opts.adapters = args[i + 1];
    else if (args[i] === "--runs") opts.runs = args[i + 1];
    else if (args[i] === "--json") opts.json = "1";
    else if (args[i] === "--help") opts.help = "1";
    else if (!cmd && !args[i].startsWith("-")) cmd = args[i];
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if (!opts.query) {
    console.error(USAGE);
    process.exit(2);
  }
  const d = defaults();
  const inputs: RouterInputs = {
    registryPath: opts.registry ? resolve(opts.registry) : d.registryPath,
    workflowsPath: opts.workflows ? resolve(opts.workflows) : d.workflowsPath,
    mapPath: opts.map ? resolve(opts.map) : d.mapPath,
    rulesPath: opts.rules ? resolve(opts.rules) : d.rulesPath,
    skillsDir: resolve(join(process.cwd(), "skills")),
  };

  if (cmd === "plan") {
    const runtimeDir = opts.runtime ? resolve(opts.runtime) : resolve(join(process.cwd(), "runtime"));
    const adaptersDir = opts.adapters ? resolve(opts.adapters) : resolve(join(process.cwd(), "adapters"));
    const runsDir = opts.runs ? resolve(opts.runs) : resolve(join(runtimeDir, "workflow-runs"));
    const p: RuntimePlan = plan(inputs, opts.query, runtimeDir, adaptersDir, runsDir);
    if (opts.json) {
      console.log(JSON.stringify(p, null, 2));
    } else {
      console.log(`workflow: ${p.workflow_id} | result: ${p.result} | loaded: ${p.skills_loaded.filter((s) => s.load_status === "LOADED").length}/${p.required_skills.length}`);
    }
    process.exit(p.result === "PASS" ? 0 : p.result === "WARN" ? 1 : 2);
  }

  const r: ResolveResult = resolveRoute(inputs, opts.query);
  if (opts.json) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    console.log(`intent: ${r.intent ?? "none"} | workflow: ${r.workflow ?? "none"} | confidence: ${r.confidence}`);
    console.log(`primary_skill: ${r.primary_skill ?? "none"} | match: ${r.match_level}${r.fallback ? "（fallback，不自动执行）" : ""}`);
  }
  process.exit(r.match_level === "error" ? 2 : r.fallback ? 1 : 0);
}

main();
