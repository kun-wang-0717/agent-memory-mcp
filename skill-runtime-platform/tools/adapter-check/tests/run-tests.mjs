import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import yaml from "js-yaml";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const fixtures = join(toolDir, "tests", "fixtures");
const outDir = join(toolDir, "tests", "output");
mkdirSync(outDir, { recursive: true });

function buildBaseline(regPath) {
  const h = createHash("sha256").update(readFileSync(regPath)).digest("hex");
  return { baseline_version: "v2", registry: { sha256: h, skill_count: yaml.load(readFileSync(regPath, "utf8")).user_skills.length }, skills: [] };
}

function run(fixture, extraArgs = []) {
  const regPath = join(fixtures, fixture);
  const basePath = join(outDir, "baseline-" + fixture.replace(".yaml", ".json"));
  writeFileSync(basePath, JSON.stringify(buildBaseline(regPath)));
  let stdout = "";
  let code = -1;
  try {
    stdout = execFileSync(process.execPath, [cli, "validate", "--registry", regPath, "--baseline", basePath, "--json", ...extraArgs], { encoding: "utf8" });
    code = 0;
  } catch (e) {
    stdout = String(e.stdout ?? "");
    code = e.status ?? 2;
  }
  const start = stdout.indexOf("{");
  return { code, out: start >= 0 ? JSON.parse(stdout.slice(start)) : null };
}

const cases = [
  {
    id: "test-valid-adapter",
    run: () => run("valid-registry.yaml"),
    assert: (r) => {
      if (r.code !== 0) return `期望退出码 0，实际 ${r.code}`;
      if (r.out.result !== "PASS") return `期望 PASS，实际 ${r.out.result}`;
      return null;
    },
  },
  {
    id: "test-high-risk-skill",
    run: () => run("high-risk-registry.yaml"),
    assert: (r) => {
      if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
      if (r.out.result !== "WARN") return `期望 WARN，实际 ${r.out.result}`;
      if (r.out.skills[0].adapter_status !== "WARN") return "skill 应为 WARN";
      return null;
    },
  },
  {
    id: "test-missing-dependency",
    run: () => run("missing-dep-registry.yaml"),
    assert: (r) => {
      if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
      if (r.out.result !== "BLOCK") return `期望 BLOCK，实际 ${r.out.result}`;
      if (!r.out.skills[0].warnings.some((w) => w.includes("A6"))) return "warnings 应包含 A6 依赖缺失";
      return null;
    },
  },
  {
    id: "test-manual-only",
    run: () => run("valid-registry.yaml"),
    assert: (r) => {
      if (r.code !== 0) return `期望退出码 0，实际 ${r.code}`;
      const s = r.out.skills[0];
      if (s.adapter_mode !== "manual") return `adapter_mode 应为 manual，实际 ${s.adapter_mode}`;
      if (s.context_mode !== "manual_only") return `context_mode 应为 manual_only，实际 ${s.context_mode}`;
      if (s.invocation_mode !== "manual") return `invocation_mode 应为 manual，实际 ${s.invocation_mode}`;
      return null;
    },
  },
  {
    id: "test-pending-review",
    run: () => run("pending-review-registry.yaml"),
    assert: (r) => {
      if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
      if (r.out.result !== "WARN") return `期望 WARN，实际 ${r.out.result}`;
      if (!r.out.skills[0].warnings.some((w) => w.includes("A7"))) return "warnings 应包含 A7 pending review";
      return null;
    },
  },
];

const results = [];
for (const c of cases) {
  const r = c.run();
  const err = c.assert(r);
  const pass = err === null;
  results.push({ id: c.id, exit: r.code, result: r.out?.result, pass, error: err });
  console.log(`${pass ? "PASS" : "FAIL"} ${c.id}: exit=${r.code} result=${r.out?.result} ${err ?? ""}`);
}
writeFileSync(join(outDir, "test-results.json"), JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.pass) ? 0 : 1);
