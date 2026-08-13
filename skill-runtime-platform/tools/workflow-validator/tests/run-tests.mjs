import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const outDir = join(toolDir, "tests", "output");
mkdirSync(outDir, { recursive: true });

function run(args, cwd = outDir) {
  let stdout = "";
  let code = -1;
  try {
    stdout = execFileSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd });
    code = 0;
  } catch (e) {
    stdout = String(e.stdout ?? "");
    code = e.status ?? 2;
  }
  return { code, stdout };
}

function rmrf(p) {
  if (existsSync(p)) rmSync(p, { recursive: true, force: true });
}

const fixtureDir = join(outDir, "fixtures");
rmrf(fixtureDir);
mkdirSync(join(fixtureDir, "adapters"), { recursive: true });

const registryFixture = join(fixtureDir, "registry.yaml");
writeFileSync(registryFixture, `
user_skills:
  - name: test-valid
    skill_id: usr-test-valid
    dependencies: []
  - name: test-research
    skill_id: usr-test-research
    dependencies: [test-valid]
  - name: test-no-adapter
    skill_id: usr-test-no-adapter
    dependencies: []
`.trim());

for (const [sid, name] of [["usr-test-valid", "utility-agent"], ["usr-test-research", "research-agent"]]) {
  writeFileSync(join(fixtureDir, "adapters", `${sid}.yaml`), `adapter_version: v1\nskill_id: ${sid}\nagent_type: ${name}\n`);
}

function writeWorkflow(id, steps) {
  const p = join(fixtureDir, `${id}.yaml`);
  writeFileSync(p, `workflow_id: ${id}\nversion: v1\nsteps:\n${steps.map((s) => `  - skill: ${s}`).join("\n")}\n`);
  return p;
}

function writeWfRegistry(name, workflowsYaml) {
  const p = join(fixtureDir, `${name}.yaml`);
  writeFileSync(p, `version: v1\nworkflows:\n${workflowsYaml.replace(/^\n/, "")}`);
  return p;
}

const validWf = writeWorkflow("wf-valid", ["test-valid", "test-research"]);
const unknownWf = writeWorkflow("wf-unknown", ["test-valid", "no-such-skill"]);
const dupWf = writeWorkflow("wf-dup", ["test-valid", "test-valid"]);

const regValid = writeWfRegistry("reg-valid", `
  - workflow_id: wf-a
    trigger: {intent: [测试A]}
    steps:
      - id: s1
        skill: test-valid
      - id: s2
        skill: test-research
`);

const regDupId = writeWfRegistry("reg-dup-id", `
  - workflow_id: wf-a
    trigger: {intent: [测试]}
    steps:
      - id: s1
        skill: test-valid
  - workflow_id: wf-a
    trigger: {intent: [测试2]}
    steps:
      - id: s2
        skill: test-research
`);

const regNoTrigger = writeWfRegistry("reg-no-trigger", `
  - workflow_id: wf-a
    steps:
      - id: s1
        skill: test-valid
`);

const regToolMissing = writeWfRegistry("reg-tool-missing", `
  - workflow_id: wf-a
    trigger: {intent: [测试]}
    steps:
      - id: s1
        skill: test-valid
      - id: s2
        tool: scripts/does-not-exist.py
`);

const regStepDup = writeWfRegistry("reg-step-dup", `
  - workflow_id: wf-a
    trigger: {intent: [测试]}
    steps:
      - id: same
        skill: test-valid
      - id: same
        skill: test-research
`);

const cases = [];

cases.push({
  id: "test-valid-workflow",
  run: () => {
    const r = run(["validate-one", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflow", validWf]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 0) return `期望退出码 0，实际 ${r.code}: ${r.stdout}`;
    if (!r.stdout.includes("W1=PASS W2=PASS W3=PASS")) return "W1/W2/W3 应全 PASS";
    return null;
  },
});

cases.push({
  id: "test-unknown-skill",
  run: () => {
    const r = run(["validate-one", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflow", unknownWf]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("W1")) return "应包含 W1 错误";
    return null;
  },
});

cases.push({
  id: "test-missing-adapter",
  run: () => {
    const wf = writeWorkflow("wf-no-adapter", ["test-no-adapter"]);
    const r = run(["validate-one", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflow", wf]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("W2")) return "应包含 W2 错误";
    return null;
  },
});

cases.push({
  id: "test-duplicate-steps",
  run: () => {
    const r = run(["validate-one", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflow", dupWf]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 1) return `期望退出码 1（WARN），实际 ${r.code}`;
    if (!r.stdout.includes("W3 重复步骤")) return "应包含重复步骤警告";
    return null;
  },
});

cases.push({
  id: "test-real-workflows",
  run: () => {
    const r = run(["validate", "--registry", "C:/Users/Admin/Projects/user-skills/registry.yaml",
      "--adapters", "C:/Users/Admin/Projects/user-skills/adapters",
      "--workflows", "C:/Users/Admin/Projects/user-skills/workflows",
      "--json", join(outDir, "real.json")]);
    const json = JSON.parse(readFileSync(join(outDir, "real.json"), "utf8"));
    return { r, json };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `期望退出码 0，实际 ${r.r.code}: ${r.r.stdout}`;
    if (r.json.length !== 4) return `期望 4 个 workflow，实际 ${r.json.length}`;
    if (!r.json.every((w) => w.result === "PASS")) return `应全部 PASS: ${JSON.stringify(r.json.map((w) => [w.workflow_id, w.result]))}`;
    return null;
  },
});

cases.push({
  id: "test-registry-valid",
  run: () => {
    const r = run(["validate-registry", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflows", regValid]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 0) return `期望退出码 0，实际 ${r.code}: ${r.stdout}`;
    if (!r.stdout.includes("WR1=PASS WR2=PASS WR3=PASS WR4=PASS WR5=PASS")) return "WR1-WR5 应全 PASS";
    return null;
  },
});

cases.push({
  id: "test-registry-duplicate-id",
  run: () => {
    const r = run(["validate-registry", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflows", regDupId]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("WR1")) return "应包含 WR1 错误";
    return null;
  },
});

cases.push({
  id: "test-registry-empty-trigger",
  run: () => {
    const r = run(["validate-registry", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflows", regNoTrigger]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("WR2")) return "应包含 WR2 错误";
    return null;
  },
});

cases.push({
  id: "test-registry-tool-missing",
  run: () => {
    const r = run(["validate-registry", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflows", regToolMissing]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("WR5")) return "应包含 WR5 错误";
    return null;
  },
});

cases.push({
  id: "test-registry-step-dup",
  run: () => {
    const r = run(["validate-registry", "--registry", registryFixture, "--adapters", join(fixtureDir, "adapters"), "--workflows", regStepDup]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("step id 重复")) return "应包含 step id 重复错误";
    return null;
  },
});

cases.push({
  id: "test-real-workflow-registry",
  run: () => {
    const r = run(["validate-registry", "--registry", "C:/Users/Admin/Projects/user-skills/registry.yaml",
      "--adapters", "C:/Users/Admin/Projects/user-skills/adapters",
      "--workflows", "C:/Users/Admin/Projects/user-skills/workflow-registry.yaml",
      "--json", join(outDir, "real-registry.json")]);
    const json = JSON.parse(readFileSync(join(outDir, "real-registry.json"), "utf8"));
    return { r, json };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `期望退出码 0，实际 ${r.r.code}: ${r.r.stdout}`;
    if (r.json.workflows_checked !== 7) return `期望 7 个 workflow，实际 ${r.json.workflows_checked}`;
    if (!r.json.workflows.every((w) => w.result === "PASS")) return `应全部 PASS: ${JSON.stringify(r.json.workflows.map((w) => [w.workflow_id, w.result]))}`;
    return null;
  },
});

const results = [];
for (const c of cases) {
  const r = c.run();
  const err = c.assert(r);
  const pass = err === null;
  results.push({ id: c.id, pass, error: err });
  console.log(`${pass ? "PASS" : "FAIL"} ${c.id}: ${err ?? "ok"}`);
}
writeFileSync(join(outDir, "test-results.json"), JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.pass) ? 0 : 1);
