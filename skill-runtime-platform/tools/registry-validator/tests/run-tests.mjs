import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const fixtures = join(toolDir, "tests", "fixtures");
const outDir = join(toolDir, "tests", "output");
mkdirSync(outDir, { recursive: true });

function run(fixture) {
  let stdout = "";
  let code = -1;
  try {
    stdout = execFileSync(process.execPath, [cli, "check", "--registry", join(fixtures, fixture), "--json"], {
      encoding: "utf8",
    });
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
    id: "valid-registry",
    fixture: "valid-registry.yaml",
    expect: { code: 0, result: "PASS" },
    assert: (r) => {
      if (r.code !== 0) return `期望退出码 0，实际 ${r.code}`;
      if (r.out.result !== "PASS") return `期望 PASS，实际 ${r.out.result}`;
      return null;
    },
  },
  {
    id: "missing-quality-gate",
    fixture: "missing-quality-gate.yaml",
    expect: { code: 2, result: "FAIL" },
    assert: (r) => {
      if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
      if (r.out.result !== "FAIL") return `期望 FAIL，实际 ${r.out.result}`;
      if (!r.out.errors.some((e) => e.includes("quality_gate"))) return "errors 应包含 quality_gate 缺失";
      return null;
    },
  },
  {
    id: "legacy-field",
    fixture: "legacy-field.yaml",
    expect: { code: 1, result: "WARN" },
    assert: (r) => {
      if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
      if (r.out.result !== "WARN") return `期望 WARN，实际 ${r.out.result}`;
      if (!r.out.warnings.some((w) => w.includes("Legacy field detected"))) return "warnings 应包含 Legacy field detected";
      return null;
    },
  },
  {
    id: "duplicate-skill-id",
    fixture: "duplicate-skill-id.yaml",
    expect: { code: 2, result: "FAIL" },
    assert: (r) => {
      if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
      if (r.out.result !== "FAIL") return `期望 FAIL，实际 ${r.out.result}`;
      if (!r.out.errors.some((e) => e.includes("重复"))) return "errors 应包含重复 skill_id";
      return null;
    },
  },
  {
    id: "invalid-enum",
    fixture: "invalid-enum.yaml",
    expect: { code: 2, result: "FAIL" },
    assert: (r) => {
      if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
      if (r.out.result !== "FAIL") return `期望 FAIL，实际 ${r.out.result}`;
      if (!r.out.errors.some((e) => e.includes("quality_gate.status 非法"))) return "errors 应包含 status 非法";
      return null;
    },
  },
];

const results = [];
for (const c of cases) {
  const r = run(c.fixture);
  const err = c.assert(r);
  const pass = err === null;
  results.push({ id: c.id, fixture: c.fixture, exit: r.code, result: r.out?.result, pass, error: err });
  console.log(`${pass ? "PASS" : "FAIL"} ${c.id}: exit=${r.code} result=${r.out?.result} ${err ?? ""}`);
}
writeFileSync(join(outDir, "test-results.json"), JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.pass) ? 0 : 1);
