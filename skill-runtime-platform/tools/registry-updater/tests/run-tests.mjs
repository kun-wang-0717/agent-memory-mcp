import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import yaml from "js-yaml";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const fixtures = join(toolDir, "tests", "fixtures");
const outDir = join(toolDir, "tests", "output");
mkdirSync(outDir, { recursive: true });

function runPlan(args) {
  let stdout = "";
  let code = -1;
  try {
    stdout = execFileSync(process.execPath, [cli, "plan", ...args, "--json"], { encoding: "utf8" });
    code = 0;
  } catch (e) {
    stdout = String(e.stdout ?? "");
    code = e.status ?? 2;
  }
  const start = stdout.indexOf("{");
  return { code, plan: start >= 0 ? JSON.parse(stdout.slice(start)) : null };
}

const cases = [];

// 1. 自动字段更新
cases.push({
  id: "test-auto-fields-update",
  label: "quality_gate/token_budget/manifest 自动字段映射",
  run: () =>
    runPlan([
      "--registry", join(fixtures, "registry-fixture.yaml"),
      "--check", join(fixtures, "check-fixture.json"),
      "--out", join(outDir, "test-auto-fields-update"),
    ]),
  assert: (r) => {
    const fields = r.plan.skills[0].changes.map((c) => c.field);
    for (const f of ["quality_gate.status", "quality_gate.risk_level", "quality_gate.checks", "quality_gate.warnings", "quality_gate.recommendations", "token_budget.estimation_method", "manifest.status"]) {
      if (!fields.includes(f)) return `缺少变更字段 ${f}（实际: ${fields.join(",")}）`;
    }
    const manifest = r.plan.skills[0].changes.find((c) => c.field === "manifest.status");
    if (manifest?.new !== "validated") return "manifest.status 应为 validated";
    const risk = r.plan.skills[0].changes.find((c) => c.field === "quality_gate.risk_level");
    if (risk?.new !== "MEDIUM") return "risk_level 应为 MEDIUM";
    const method = r.plan.skills[0].changes.find((c) => c.field === "token_budget.estimation_method");
    if (method?.new !== "cjk-weighted") return "estimation_method 应为 cjk-weighted";
    return null;
  },
});

// 2. 人工字段保护
cases.push({
  id: "test-manual-field-protection",
  label: "人工字段不会被自动修改",
  run: () =>
    runPlan([
      "--registry", join(fixtures, "registry-fixture.yaml"),
      "--check", join(fixtures, "check-fixture.json"),
      "--out", join(outDir, "test-manual-field-protection"),
    ]),
  assert: (r) => {
    const manual = ["category", "dependencies", "invocation", "context_strategy", "agent_compatibility", "upstream", "lifecycle", "review"];
    const bad = r.plan.skills[0].changes.filter((c) => manual.some((m) => c.field.startsWith(m)));
    if (bad.length) return `人工字段被修改: ${bad.map((c) => c.field).join(",")}`;
    return null;
  },
});

// 3. 幂等
cases.push({
  id: "test-idempotent",
  label: "同一 JSON 连续两次（应用后）无 diff",
  run: () => {
    const first = runPlan([
      "--registry", join(fixtures, "registry-fixture.yaml"),
      "--check", join(fixtures, "check-fixture.json"),
      "--out", join(outDir, "test-idempotent"),
    ]);
    // 模拟 apply：把变更写入 registry 副本
    const registry = JSON.parse(JSON.stringify(
      yaml.load(readFileSync(join(fixtures, "registry-fixture.yaml"), "utf8")),
    ));
    const entry = registry.user_skills.find((u) => u.name === "etf-trading-analyst");
    const setPath = (obj, path, val) => {
      const keys = path.split(".");
      let cur = obj;
      for (let i = 0; i < keys.length - 1; i++) cur = cur[keys[i]] ??= {};
      cur[keys[keys.length - 1]] = val;
    };
    for (const c of first.plan.skills[0].changes) setPath(entry, c.field, c.new);
    const updatedPath = join(outDir, "test-idempotent", "registry-updated.yaml");
    writeFileSync(updatedPath, yaml.dump(registry, { noRefs: true, lineWidth: 100 }));
    const second = runPlan([
      "--registry", updatedPath,
      "--check", join(fixtures, "check-fixture.json"),
      "--out", join(outDir, "test-idempotent", "second"),
    ]);
    return { code: second.code, plan: second.plan };
  },
  assert: (r) => {
    if (r.plan.skills[0].changes.length !== 0) {
      return `第二次执行仍有 ${r.plan.skills[0].changes.length} 个变更: ${r.plan.skills[0].changes.map((c) => c.field).join(",")}`;
    }
    return null;
  },
});

// 4. Schema 校验失败
cases.push({
  id: "test-schema-validation",
  label: "非法 risk_level 触发 Schema FAIL，禁止 apply",
  run: () =>
    runPlan([
      "--registry", join(fixtures, "registry-fixture.yaml"),
      "--check", join(fixtures, "check-fixture-invalid.json"),
      "--out", join(outDir, "test-schema-validation"),
    ]),
  assert: (r) => {
    if (r.code !== 1) return `期望退出码 1，实际 ${r.code}`;
    if (r.plan.summary.validation !== "FAIL") return "validation 应为 FAIL";
    if (!r.plan.skills[0].validation.errors.some((e) => e.includes("risk_level"))) {
      return "errors 应包含 risk_level 非法";
    }
    return null;
  },
});

// 5. 冲突检测
cases.push({
  id: "test-conflict-detection",
  label: "人工字段冲突 → MANUAL_REVIEW_REQUIRED",
  run: () =>
    runPlan([
      "--registry", join(fixtures, "registry-fixture.yaml"),
      "--check", join(fixtures, "check-fixture.json"),
      "--skill-yaml", join(fixtures, "skill-yaml-conflict.yaml"),
      "--out", join(outDir, "test-conflict-detection"),
    ]),
  assert: (r) => {
    const mr = r.plan.skills[0].manual_review;
    if (mr.length === 0) return "manual_review 应为空";
    const ctx = mr.find((m) => m.field === "context_strategy");
    if (!ctx) return "缺少 context_strategy 冲突";
    if (ctx.reason !== "MANUAL_REVIEW_REQUIRED") return "reason 应为 MANUAL_REVIEW_REQUIRED";
    return null;
  },
});

const results = [];
for (const c of cases) {
  const r = c.run();
  const err = c.assert(r);
  const pass = err === null;
  results.push({ id: c.id, label: c.label, pass, error: err });
  console.log(`${pass ? "PASS" : "FAIL"} ${c.id}: ${err ?? "ok"}`);
}

// ---------------- Apply v1 用例 ----------------
function runApply(args, env = {}) {
  let stdout = "";
  let code = -1;
  try {
    stdout = execFileSync(
      process.execPath,
      [cli, "apply", ...args, "--json"],
      { encoding: "utf8", env: { ...process.env, ...env } },
    );
    code = 0;
  } catch (e) {
    stdout = String(e.stdout ?? "");
    code = e.status ?? 2;
  }
  const start = stdout.indexOf("{");
  return { code, result: start >= 0 ? JSON.parse(stdout.slice(start)) : null };
}

function tempRegistry(id) {
  const dir = join(outDir, "apply", id);
  mkdirSync(dir, { recursive: true });
  const reg = join(dir, "registry.yaml");
  writeFileSync(reg, readFileSync(join(fixtures, "registry-fixture.yaml"), "utf8"));
  return { dir, reg };
}

const applyCases = [
  {
    id: "test-apply-success",
    label: "自动字段正确写入 + 审计报告",
    run: () => {
      const { dir, reg } = tempRegistry("test-apply-success");
      const r = runApply([
        "--registry", reg,
        "--plan", join(fixtures, "apply", "plan-valid.yaml"),
        "--backup-dir", join(dir, "backup"),
        "--confirm",
      ]);
      const after = yaml.load(readFileSync(reg, "utf8"));
      const entry = after.user_skills.find((u) => u.name === "etf-trading-analyst");
      return {
        code: r.code,
        status: r.result?.status,
        report: r.result,
        entry,
        backupExists: readdirSyncSafe(join(dir, "backup")).some((f) => f.endsWith(".bak")),
        reportExists: readdirSyncSafe(join(dir, "backup")).includes("REGISTRY_APPLY_REPORT.md"),
      };
    },
    assert: (r) => {
      if (r.status !== "APPLIED") return `status 应为 APPLIED，实际 ${r.status}`;
      if (r.entry.quality_gate?.risk_level !== "MEDIUM") return "quality_gate.risk_level 未写入";
      if (r.entry.token_budget?.estimation_method !== "cjk-weighted") return "token_budget.estimation_method 未写入";
      if (r.entry.manifest?.status !== "validated") return "manifest.status 未写入";
      if (!r.backupExists) return "backup 文件不存在";
      if (!r.reportExists) return "REGISTRY_APPLY_REPORT.md 不存在";
      return null;
    },
  },
  {
    id: "test-backup-created",
    label: "backup 文件与 sha256 记录",
    run: () => {
      const { dir, reg } = tempRegistry("test-backup-created");
      runApply([
        "--registry", reg,
        "--plan", join(fixtures, "apply", "plan-valid.yaml"),
        "--backup-dir", join(dir, "backup"),
        "--confirm",
      ]);
      const files = readdirSyncSafe(join(dir, "backup"));
      return { bak: files.some((f) => f.endsWith(".bak")), sha: files.some((f) => f.endsWith(".sha256")) };
    },
    assert: (r) => {
      if (!r.bak) return "缺少 .bak 备份";
      if (!r.sha) return "缺少 .sha256 记录";
      return null;
    },
  },
  {
    id: "test-manual-field-block",
    label: "人工字段禁止修改",
    run: () => {
      const { dir, reg } = tempRegistry("test-manual-field-block");
      const before = readFileSync(reg, "utf8");
      const r = runApply([
        "--registry", reg,
        "--plan", join(fixtures, "apply", "plan-manual-field.yaml"),
        "--backup-dir", join(dir, "backup"),
        "--confirm",
      ]);
      return {
        status: r.result?.status,
        unchanged: readFileSync(reg, "utf8") === before,
        backupCreated: readdirSyncSafe(join(dir, "backup")).length > 0,
      };
    },
    assert: (r) => {
      if (r.status !== "FAILED") return `status 应为 FAILED，实际 ${r.status}`;
      if (!r.unchanged) return "registry 被修改了";
      if (r.backupCreated) return "不应创建 backup";
      return null;
    },
  },
  {
    id: "test-rollback",
    label: "写入失败自动恢复备份",
    run: () => {
      const { dir, reg } = tempRegistry("test-rollback");
      const before = readFileSync(reg, "utf8");
      const r = runApply(
        [
          "--registry", reg,
          "--plan", join(fixtures, "apply", "plan-valid.yaml"),
          "--backup-dir", join(dir, "backup"),
          "--confirm",
        ],
        { REGISTRY_UPDATER_TEST_FAIL_AFTER_BACKUP: "1" },
      );
      const files = readdirSyncSafe(join(dir, "backup"));
      return {
        status: r.result?.status,
        restored: r.result?.rollback?.restored,
        registryRestored: readFileSync(reg, "utf8") === before,
        rollbackReport: files.includes("REGISTRY_APPLY_ROLLBACK_REPORT.md"),
      };
    },
    assert: (r) => {
      if (r.status !== "FAILED") return `status 应为 FAILED，实际 ${r.status}`;
      if (!r.restored) return "未标记恢复";
      if (!r.registryRestored) return "registry 未恢复为备份内容";
      if (!r.rollbackReport) return "缺少 REGISTRY_APPLY_ROLLBACK_REPORT.md";
      return null;
    },
  },
  {
    id: "test-idempotent-apply",
    label: "重复 apply 无变化（ALREADY_APPLIED）",
    run: () => {
      const { dir, reg } = tempRegistry("test-idempotent-apply");
      const args = [
        "--registry", reg,
        "--plan", join(fixtures, "apply", "plan-valid.yaml"),
        "--backup-dir", join(dir, "backup"),
        "--confirm",
      ];
      const first = runApply(args);
      const second = runApply(args);
      return { first: first.result?.status, second: second.result?.status, secondFields: second.result?.fields_modified };
    },
    assert: (r) => {
      if (r.first !== "APPLIED") return `第一次应为 APPLIED，实际 ${r.first}`;
      if (r.second !== "ALREADY_APPLIED") return `第二次应为 ALREADY_APPLIED，实际 ${r.second}`;
      if (r.secondFields !== 0) return "第二次不应有修改";
      return null;
    },
  },
  {
    id: "test-confirm-required",
    label: "缺少 --confirm 不能执行",
    run: () => {
      const { dir, reg } = tempRegistry("test-confirm-required");
      const before = readFileSync(reg, "utf8");
      const r = runApply([
        "--registry", reg,
        "--plan", join(fixtures, "apply", "plan-valid.yaml"),
        "--backup-dir", join(dir, "backup"),
      ]);
      return { status: r.result?.status, unchanged: readFileSync(reg, "utf8") === before, code: r.code };
    },
    assert: (r) => {
      if (r.status !== "CONFIRMATION_REQUIRED") return `status 应为 CONFIRMATION_REQUIRED，实际 ${r.status}`;
      if (!r.unchanged) return "registry 被修改了";
      if (r.code !== 2) return `退出码应为 2，实际 ${r.code}`;
      return null;
    },
  },
];

function readdirSyncSafe(p) {
  try {
    return readdirSync(p);
  } catch {
    return [];
  }
}

for (const c of applyCases) {
  const r = c.run();
  const err = c.assert(r);
  const pass = err === null;
  results.push({ id: c.id, label: c.label, pass, error: err });
  console.log(`${pass ? "PASS" : "FAIL"} ${c.id}: ${err ?? "ok"}`);
}

const allPass = results.every((r) => r.pass);
writeFileSync(join(outDir, "test-results.json"), JSON.stringify(results, null, 2));
process.exit(allPass ? 0 : 1);
