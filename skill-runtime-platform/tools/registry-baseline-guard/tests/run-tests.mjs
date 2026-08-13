import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import yaml from "js-yaml";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const fixtures = join(toolDir, "tests", "fixtures");
const base = join(fixtures, "base");
const outDir = join(toolDir, "tests", "output");
mkdirSync(outDir, { recursive: true });

function sha256File(p) {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}
function dirHash(root) {
  const h = createHash("sha256");
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) {
        if (!["__pycache__", ".git", "node_modules"].includes(e.name)) walk(p);
      } else {
        h.update(p.slice(root.length + 1));
        h.update("\0");
        h.update(readFileSync(p));
      }
    }
  };
  walk(root);
  return h.digest("hex");
}

function buildBaseline(regPath) {
  const reg = yaml.load(readFileSync(regPath, "utf8"));
  const skillsRoot = join(base, "skills");
  return {
    baseline_version: "v1",
    freeze_time: "2026-08-06T00:00:00Z",
    registry: {
      path: regPath,
      sha256: sha256File(regPath),
      schema_version: "v1.2",
      skill_count: reg.user_skills.length,
    },
    skills: reg.user_skills.map((u) => ({
      skill_id: u.skill_id,
      name: u.name,
      current_path: join(skillsRoot, u.name),
      manifest_version: u.manifest.version,
      lifecycle_status: u.lifecycle.status,
      quality_gate_status: u.quality_gate.status,
      token_budget: u.token_budget,
      skill_hash: dirHash(join(skillsRoot, u.name)),
      skill_yaml_hash: sha256File(join(skillsRoot, u.name, "skill.yaml")),
    })),
    tools: { skill_check: "1.1.0", registry_validator: "1.0.0", registry_updater: "1.0.0" },
  };
}

function buildBaselineV2(regPath) {
  const reg = yaml.load(readFileSync(regPath, "utf8"));
  const skillsRoot = join(base, "skills");
  return {
    baseline_version: "v2",
    freeze_time: "2026-08-06T00:00:00Z",
    registry: {
      path: regPath,
      sha256: sha256File(regPath),
      schema_version: "v1.2",
      skill_count: reg.user_skills.length,
    },
    skills: reg.user_skills.map((u) => {
      const manual = {};
      for (const f of ["category", "description", "dependencies", "invocation", "context_strategy", "agent_compatibility", "tier", "upstream"]) {
        if (u[f] !== undefined) manual[f] = u[f];
      }
      return {
        skill_id: u.skill_id,
        name: u.name,
        current_path: join(skillsRoot, u.name),
        skill_hash: dirHash(join(skillsRoot, u.name)),
        skill_yaml_hash: sha256File(join(skillsRoot, u.name, "skill.yaml")),
        manifest: u.manifest,
        quality_gate: u.quality_gate,
        token_budget: u.token_budget,
        lifecycle: u.lifecycle,
        review: u.review,
        manual_fields: manual,
      };
    }),
    tools: { skill_check: "1.1.0", registry_validator: "1.0.0", registry_updater: "1.0.0", baseline_generator: "2.0.0", baseline_guard: "2.0.0" },
  };
}

const baseline = buildBaseline(join(base, "registry.yaml"));
const baselinePath = join(outDir, "baseline.json");
writeFileSync(baselinePath, JSON.stringify(baseline, null, 2));
const baselineV2 = buildBaselineV2(join(base, "registry.yaml"));
const baselineV2Path = join(outDir, "baseline-v2.json");
writeFileSync(baselineV2Path, JSON.stringify(baselineV2, null, 2));

function runCompare(args) {
  let stdout = "";
  let code = -1;
  try {
    stdout = execFileSync(process.execPath, [cli, "compare", ...args, "--json"], { encoding: "utf8" });
    code = 0;
  } catch (e) {
    stdout = String(e.stdout ?? "");
    code = e.status ?? 2;
  }
  const start = stdout.indexOf("{");
  return { code, out: start >= 0 ? JSON.parse(stdout.slice(start)) : null };
}

function copyReg(id, mutate) {
  const dir = join(outDir, id);
  mkdirSync(dir, { recursive: true });
  const p = join(dir, "registry.yaml");
  const doc = yaml.load(readFileSync(join(base, "registry.yaml"), "utf8"));
  mutate(doc);
  writeFileSync(p, yaml.dump(doc, { noRefs: true, lineWidth: 100 }));
  return p;
}

const cases = [
  {
    id: "test-no-change",
    run: () => runCompare(["--baseline", baselinePath, "--registry", join(base, "registry.yaml")]),
    assert: (r) => {
      if (r.code !== 0) return `期望退出码 0，实际 ${r.code}`;
      if (r.out.result !== "PASS") return `期望 PASS，实际 ${r.out.result}`;
      return null;
    },
  },
  {
    id: "test-token-update",
    run: () => {
      const reg = copyReg("test-token-update", (d) => {
        d.user_skills[0].token_budget.estimated_tokens = 999;
      });
      return runCompare(["--baseline", baselinePath, "--registry", reg]);
    },
    assert: (r) => {
      if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
      if (r.out.result !== "WARN") return `期望 WARN，实际 ${r.out.result}`;
      const c = r.out.changes.find((x) => x.field === "token_budget");
      if (!c || c.classification !== "AUTO_ALLOWED") return "token_budget 变更应为 AUTO_ALLOWED";
      return null;
    },
  },
  {
    id: "test-quality-gate-update",
    run: () => {
      const reg = copyReg("test-quality-gate-update", (d) => {
        d.user_skills[1].quality_gate.status = "WARN";
      });
      return runCompare(["--baseline", baselinePath, "--registry", reg]);
    },
    assert: (r) => {
      if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
      const c = r.out.changes.find((x) => x.field === "quality_gate_status" || x.field === "quality_gate");
      if (!c || c.classification !== "AUTO_ALLOWED") return "quality_gate 变更应为 AUTO_ALLOWED";
      return null;
    },
  },
  {
    id: "test-skill-delete",
    run: () => {
      const reg = copyReg("test-skill-delete", (d) => {
        d.user_skills = d.user_skills.slice(0, 1);
      });
      return runCompare(["--baseline", baselinePath, "--registry", reg]);
    },
    assert: (r) => {
      if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
      if (r.out.result !== "BLOCK") return `期望 BLOCK，实际 ${r.out.result}`;
      if (!r.out.changes.some((c) => c.field === "skill_id" || c.field === "skill_count")) return "缺少 skill 删除/数量阻断";
      return null;
    },
  },
  {
    id: "test-manual-field-change",
    run: () => {
      const reg = copyReg("test-manual-field-change", (d) => {
        d.user_skills[0].current_path = "C:\\CHANGED\\path\\skill-a";
      });
      return runCompare(["--baseline", baselinePath, "--registry", reg]);
    },
    assert: (r) => {
      if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
      if (r.out.result !== "BLOCK") return `期望 BLOCK，实际 ${r.out.result}`;
      const c = r.out.changes.find((x) => x.field === "current_path");
      if (!c || c.classification !== "BLOCKED") return "current_path 变更应为 BLOCKED";
      return null;
    },
  },
  {
    id: "test-schema-change",
    run: () => {
      const reg = copyReg("test-schema-change", () => {});
      return runCompare(["--baseline", baselinePath, "--registry", reg, "--schema", join(fixtures, "schema-v1.3.yaml")]);
    },
    assert: (r) => {
      if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
      if (r.out.result !== "BLOCK") return `期望 BLOCK，实际 ${r.out.result}`;
      if (!r.out.changes.some((c) => c.field === "schema_version" && c.classification === "BLOCKED")) return "schema_version 变更应为 BLOCKED";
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

// ---- v2 用例 ----
const v2Cases = [
  {
    id: "test-review-change",
    run: () => {
      const reg = copyReg("test-review-change", (d) => {
        d.user_skills[0].review.reviewer = "human-A";
      });
      return runCompare(["--baseline", baselineV2Path, "--registry", reg]);
    },
    assert: (r) => {
      if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
      if (r.out.result !== "WARN") return `期望 WARN，实际 ${r.out.result}`;
      const c = r.out.changes.find((x) => x.field === "review");
      if (!c || c.classification !== "REVIEW_REQUIRED") return "review 变更应为 REVIEW_REQUIRED";
      if (c.risk !== "medium") return "review 变更 risk 应为 medium";
      return null;
    },
  },
  {
    id: "test-manual-field-change-v2",
    run: () => {
      const reg = copyReg("test-manual-field-change-v2", (d) => {
        d.user_skills[1].category = "investment";
      });
      return runCompare(["--baseline", baselineV2Path, "--registry", reg]);
    },
    assert: (r) => {
      if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
      if (r.out.result !== "BLOCK") return `期望 BLOCK，实际 ${r.out.result}`;
      const c = r.out.changes.find((x) => x.field.startsWith("manual_fields."));
      if (!c || c.classification !== "BLOCKED") return "manual_fields 变更应为 BLOCKED";
      if (c.risk !== "high") return "manual_fields 变更 risk 应为 high";
      return null;
    },
  },
  {
    id: "test-lifecycle-change",
    run: () => {
      const reg = copyReg("test-lifecycle-change", (d) => {
        d.user_skills[0].lifecycle.status = "Deprecated";
      });
      return runCompare(["--baseline", baselineV2Path, "--registry", reg]);
    },
    assert: (r) => {
      if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
      if (r.out.result !== "WARN") return `期望 WARN，实际 ${r.out.result}`;
      const c = r.out.changes.find((x) => x.field === "lifecycle");
      if (!c || c.classification !== "REVIEW_REQUIRED") return "lifecycle 变更应为 REVIEW_REQUIRED";
      return null;
    },
  },
  {
    id: "test-baseline-v1-compatible",
    run: () => runCompare(["--baseline", baselinePath, "--registry", join(base, "registry.yaml")]),
    assert: (r) => {
      if (r.code !== 0) return `v1 兼容期望退出码 0，实际 ${r.code}`;
      if (r.out.result !== "PASS") return `v1 兼容期望 PASS，实际 ${r.out.result}`;
      return null;
    },
  },
  {
    id: "test-no-change-v2",
    run: () => runCompare(["--baseline", baselineV2Path, "--registry", join(base, "registry.yaml")]),
    assert: (r) => {
      if (r.code !== 0) return `期望退出码 0，实际 ${r.code}`;
      if (r.out.result !== "PASS") return `期望 PASS，实际 ${r.out.result}`;
      return null;
    },
  },
  {
    id: "test-approved-manual-field",
    run: () => {
      const reg = copyReg("test-approved-manual-field", (d) => {
        d.user_skills[0].context_strategy = "load_on_demand";
      });
      const without = runCompare(["--baseline", baselineV2Path, "--registry", reg]);
      const withApproval = runCompare(["--baseline", baselineV2Path, "--registry", reg, "--approved-manual-fields", "context_strategy"]);
      return { without, withApproval };
    },
    assert: (r) => {
      if (r.without.code !== 2 || r.without.out.result !== "BLOCK") return "无批准时 context_strategy 变更应为 BLOCK";
      if (r.withApproval.code !== 1 || r.withApproval.out.result !== "WARN") return "批准后应为 WARN";
      const c = r.withApproval.out.changes.find((x) => x.field === "manual_fields.context_strategy");
      if (!c || c.classification !== "REVIEW_REQUIRED") return "批准后 context_strategy 应为 REVIEW_REQUIRED";
      return null;
    },
  },
];

for (const c of v2Cases) {
  const r = c.run();
  const err = c.assert(r);
  const pass = err === null;
  const displayExit = r.without ? `${r.without.code}/${r.withApproval.code}` : r.code;
  const displayResult = r.without ? `${r.without.out?.result}/${r.withApproval.out?.result}` : r.out?.result;
  results.push({ id: c.id, exit: displayExit, result: displayResult, pass, error: err });
  console.log(`${pass ? "PASS" : "FAIL"} ${c.id}: ${err ?? `exit=${displayExit} result=${displayResult}`}`);
}
writeFileSync(join(outDir, "test-results.json"), JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.pass) ? 0 : 1);
