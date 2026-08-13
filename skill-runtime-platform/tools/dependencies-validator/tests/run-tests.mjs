import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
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
mkdirSync(fixtureDir, { recursive: true });

const skillFixtureRoot = join(fixtureDir, "skills", "usr-test-valid");
mkdirSync(join(skillFixtureRoot, "scripts"), { recursive: true });
writeFileSync(join(skillFixtureRoot, "scripts", "helper.py"), "def helper():\n    return 1\n");

const registryFixture = join(fixtureDir, "registry.yaml");
writeFileSync(registryFixture, `
user_skills:
  - name: test-valid
    skill_id: usr-test-valid
    current_path: ${skillFixtureRoot.replace(/\\/g, "/")}
  - name: test-research
    skill_id: usr-test-research
`.trim());

function writeSidecar(name, body, version = "v1") {
  const p = join(fixtureDir, `${name}.yaml`);
  writeFileSync(p, `version: ${version}\nskills:\n${body.replace(/^\n/, "")}`);
  return p;
}

const validSidecar = writeSidecar("valid", `
  usr-test-valid:
    dependencies:
      skills:
        - id: test-research
          purpose: data_acquisition
          required: true
          failure_policy: block
      tools:
        - id: Python
          purpose: data_processing
      mcp: []
      external: []
`);

const unknownSidecar = writeSidecar("unknown", `
  usr-test-valid:
    dependencies:
      skills:
        - id: no-such-skill
          purpose: data_acquisition
          required: true
      tools: []
      mcp: []
      external: []
`);

const badRequiredSidecar = writeSidecar("bad-required", `
  usr-test-valid:
    dependencies:
      skills:
        - id: test-research
          required: "yes"
      tools: []
      mcp: []
      external: []
`);

const badPolicySidecar = writeSidecar("bad-policy", `
  usr-test-valid:
    dependencies:
      skills:
        - id: test-research
          failure_policy: cancel
      tools: []
      mcp: []
      external: []
`);

const badPurposeSidecar = writeSidecar("bad-purpose", `
  usr-test-valid:
    dependencies:
      skills:
        - id: test-research
          purpose: whatever
      tools: []
      mcp: []
      external: []
`);

const badWfRegistry = join(fixtureDir, "workflow-registry.yaml");
writeFileSync(badWfRegistry, `
workflows:
  - workflow_id: wf-unknown
    steps:
      - id: s1
        skill: no-such-skill
`.trim());

const wfSectionSidecar = join(fixtureDir, "wf-section.yaml");
writeFileSync(wfSectionSidecar, `
version: v1
skills:
  usr-test-valid:
    dependencies:
      skills: []
      tools: []
      mcp: []
      external: []
workflows:
  wf-valid:
    dependencies:
      skills:
        - id: test-valid
          purpose: upstream_skill
          required: true
          failure_policy: block
      tools: []
      mcp: []
      external: []
`.trim());

const wfSectionBadSidecar = join(fixtureDir, "wf-section-bad.yaml");
writeFileSync(wfSectionBadSidecar, `
version: v1
skills:
  usr-test-valid:
    dependencies:
      skills: []
      tools: []
      mcp: []
      external: []
workflows:
  wf-bad:
    dependencies:
      skills:
        - id: no-such-skill
          required: true
      tools: []
      mcp: []
      external: []
`.trim());

// ---- code 段 fixtures（dependencies-schema-v2）----
const codeValidSidecar = writeSidecar("code-valid", `
  usr-test-valid:
    dependencies:
      skills: []
      tools: []
      mcp: []
      external: []
      code:
        scripts:
          - path: scripts/helper.py
            purpose: data_processing
            runtime: python
            required: true
        requirements: []
        external_code: []
        shared: []
`, "v2");

const codeMissingScriptSidecar = writeSidecar("code-missing-script", `
  usr-test-valid:
    dependencies:
      skills: []
      tools: []
      mcp: []
      external: []
      code:
        scripts:
          - path: scripts/no-such-file.py
            purpose: data_processing
            runtime: python
            required: true
        requirements: []
        external_code: []
        shared: []
`, "v2");

const codeAbsolutePathSidecar = writeSidecar("code-absolute-path", `
  usr-test-valid:
    dependencies:
      skills: []
      tools: []
      mcp: []
      external: []
      code:
        scripts:
          - path: 'C:/scripts/helper.py'
            purpose: data_processing
            runtime: python
        requirements: []
        external_code: []
        shared: []
`, "v2");

const codeNoVersionSidecar = writeSidecar("code-no-version", `
  usr-test-valid:
    dependencies:
      skills: []
      tools: []
      mcp: []
      external: []
      code:
        scripts: []
        requirements: []
        external_code:
          - id: ftshare-client
            repo_url: https://github.com/example/FTShare.git
            required: true
            purpose: market_data
        shared: []
`, "v2");

const cases = [];

cases.push({
  id: "test-valid-sidecar",
  run: () => {
    const r = run(["validate", "--dependencies", validSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 0) return `期望退出码 0，实际 ${r.code}: ${r.stdout}`;
    if (!r.stdout.includes("D1=PASS D2=PASS D3=PASS D4=PASS D5=PASS D6=PASS D7=PASS")) return "D1-D7 应全 PASS";
    return null;
  },
});

cases.push({
  id: "test-unknown-skill-ref",
  run: () => {
    const r = run(["validate", "--dependencies", unknownSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D2")) return "应包含 D2 错误";
    return null;
  },
});

cases.push({
  id: "test-invalid-required",
  run: () => {
    const r = run(["validate", "--dependencies", badRequiredSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D3")) return "应包含 D3 错误";
    return null;
  },
});

cases.push({
  id: "test-invalid-failure-policy",
  run: () => {
    const r = run(["validate", "--dependencies", badPolicySidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D4")) return "应包含 D4 错误";
    return null;
  },
});

cases.push({
  id: "test-invalid-purpose",
  run: () => {
    const r = run(["validate", "--dependencies", badPurposeSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D1")) return "应包含 D1 错误";
    return null;
  },
});

cases.push({
  id: "test-workflow-unknown-skill",
  run: () => {
    const r = run(["validate", "--dependencies", validSidecar, "--registry", registryFixture, "--workflows", badWfRegistry]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D5")) return "应包含 D5 错误";
    return null;
  },
});

cases.push({
  id: "test-real-18-sidecar",
  run: () => {
    const r = run(["validate", "--dependencies", "C:/Users/Admin/Projects/user-skills/docs/dependencies-registry.yaml",
      "--registry", "C:/Users/Admin/Projects/user-skills/registry.yaml",
      "--workflows", "C:/Users/Admin/Projects/user-skills/docs/workflow-registry.yaml"]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 0) return `真实 sidecar 期望 PASS，实际 ${r.code}: ${r.stdout}`;
    if (!r.stdout.includes("skills: 18")) return "应检查 18 个 skill";
    if (!r.stdout.includes("D6=PASS D7=PASS")) return "D6/D7 应 PASS";
    return null;
  },
});

cases.push({
  id: "test-workflow-section-valid",
  run: () => {
    const r = run(["validate", "--dependencies", wfSectionSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 0) return `期望退出码 0，实际 ${r.code}: ${r.stdout}`;
    return null;
  },
});

cases.push({
  id: "test-workflow-section-unknown-skill",
  run: () => {
    const r = run(["validate", "--dependencies", wfSectionBadSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D2")) return "应包含 D2 错误";
    return null;
  },
});

cases.push({
  id: "test-code-valid",
  run: () => {
    const r = run(["validate", "--dependencies", codeValidSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 0) return `期望退出码 0，实际 ${r.code}: ${r.stdout}`;
    if (!r.stdout.includes("D6=PASS D7=PASS")) return "D6/D7 应 PASS";
    return null;
  },
});

cases.push({
  id: "test-code-missing-script",
  run: () => {
    const r = run(["validate", "--dependencies", codeMissingScriptSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D6")) return "应包含 D6 错误";
    return null;
  },
});

cases.push({
  id: "test-code-absolute-path",
  run: () => {
    const r = run(["validate", "--dependencies", codeAbsolutePathSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D6")) return "应包含 D6 错误";
    return null;
  },
});

cases.push({
  id: "test-code-external-no-version",
  run: () => {
    const r = run(["validate", "--dependencies", codeNoVersionSidecar, "--registry", registryFixture]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("D7")) return "应包含 D7 错误";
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