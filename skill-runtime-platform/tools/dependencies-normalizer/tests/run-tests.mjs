import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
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

const fixtureRegistry = join(outDir, "fixture-registry.yaml");
writeFileSync(fixtureRegistry, `
user_skills:
  - skill_id: usr-test-a
    name: test-a
    dependencies: []
  - skill_id: usr-test-b
    name: test-b
    dependencies: [financial-data-validation]
  - skill_id: usr-test-c
    name: test-c
    dependencies: ["FTShare MCP", Python, Whisper, "天气数据源（Open-Meteo）"]
  - skill_id: usr-test-d
    name: test-d
    dependencies: ["未知歧义项 XYZ"]
`.trim());

const cases = [];

cases.push({
  id: "test-empty-deps",
  run: () => {
    const r = run(["analyze", "--registry", fixtureRegistry, "--json", join(outDir, "out.json"), "--md", join(outDir, "out.md")]);
    const json = JSON.parse(readFileSync(join(outDir, "out.json"), "utf8"));
    const a = json.skills.find((s) => s.skill_id === "usr-test-a");
    return { r, a };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `退出码非 0: ${r.r.stdout}`;
    if (r.a.risk !== "LOW") return `usr-test-a 应为 LOW，实际 ${r.a.risk}`;
    return null;
  },
});

cases.push({
  id: "test-skill-dependency",
  run: () => {
    const json = JSON.parse(readFileSync(join(outDir, "out.json"), "utf8"));
    return json.skills.find((s) => s.skill_id === "usr-test-b");
  },
  assert: (b) => {
    if (b.proposed.skills.length !== 1 || b.proposed.skills[0] !== "financial-data-validation") return "skills 分类错误";
    if (b.risk !== "LOW") return `usr-test-b 应为 LOW，实际 ${b.risk}`;
    return null;
  },
});

cases.push({
  id: "test-mixed-categories",
  run: () => {
    const json = JSON.parse(readFileSync(join(outDir, "out.json"), "utf8"));
    return json.skills.find((s) => s.skill_id === "usr-test-c");
  },
  assert: (c) => {
    if (c.proposed.mcp.length !== 1 || c.proposed.mcp[0] !== "FTShare MCP") return "mcp 分类错误";
    if (c.proposed.tools.length !== 2) return "tools 分类错误";
    if (c.proposed.external.length !== 1) return "external 分类错误";
    if (c.risk !== "MEDIUM") return `usr-test-c 应为 MEDIUM，实际 ${c.risk}`;
    return null;
  },
});

cases.push({
  id: "test-ambiguous-high-risk",
  run: () => {
    const json = JSON.parse(readFileSync(join(outDir, "out.json"), "utf8"));
    return json.skills.find((s) => s.skill_id === "usr-test-d");
  },
  assert: (d) => {
    if (d.risk !== "HIGH") return `usr-test-d 应为 HIGH，实际 ${d.risk}`;
    if (d.ambiguous.length !== 1) return "应标记 1 个歧义项";
    return null;
  },
});

cases.push({
  id: "test-real-18-analysis",
  run: () => {
    const r = run(["analyze", "--registry", "C:/Users/Admin/Projects/user-skills/registry.yaml", "--json", join(outDir, "real.json"), "--md", join(outDir, "real.md")]);
    const json = JSON.parse(readFileSync(join(outDir, "real.json"), "utf8"));
    return { r, json };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `退出码非 0: ${r.r.stdout}`;
    if (r.json.skills_total !== 18) return `期望 18，实际 ${r.json.skills_total}`;
    if (r.json.recommended_order.length !== 18) return "推荐顺序应包含 18 项";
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
