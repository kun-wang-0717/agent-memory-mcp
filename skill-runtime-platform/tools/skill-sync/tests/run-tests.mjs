import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(toolDir, "src", "index.ts");
const fixtures = join(toolDir, "tests", "fixtures");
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

function setupRuntimeDir(name) {
  const d = join(outDir, name);
  mkdirSync(d, { recursive: true });
  return d;
}

function rmrf(p) {
  if (existsSync(p)) rmSync(p, { recursive: true, force: true });
}

const real = {
  registry: "C:/Users/Admin/Projects/user-skills/registry.yaml",
  map: "C:/Users/Admin/Projects/user-skills/mappings/skill-agent-map.yaml",
  adapters: "C:/Users/Admin/Projects/user-skills/adapters",
};

const cases = [];

// 1. 全量 18 技能同步 PASS
cases.push({
  id: "test-full-18-sync",
  run: () => {
    const rt = setupRuntimeDir("full18");
    rmrf(rt);
    mkdirSync(rt, { recursive: true });
    const a = run(["validate", "--registry", real.registry, "--map", real.map, "--adapters", real.adapters, "--runtime", rt]);
    const ap = run(["apply", "--registry", real.registry, "--map", real.map, "--adapters", real.adapters, "--runtime", rt]);
    const manifest = JSON.parse(readFileSync(join(rt, "runtime-manifest.json"), "utf8"));
    return { validate: a, apply: ap, count: manifest.skills.length, manifest };
  },
  assert: (r) => {
    if (r.validate.code !== 0) return `validate 期望 0，实际 ${r.validate.code}: ${r.validate.stdout}`;
    if (r.count !== 18) return `期望 18 技能，实际 ${r.count}`;
    const types = new Set(r.manifest.skills.map((s) => s.agent_type));
    if (!types.has("research-agent") || !types.has("utility-agent")) return "agent_type 缺失";
    return null;
  },
});

// 2. 缺失 adapter BLOCK
cases.push({
  id: "test-missing-adapter",
  run: () => {
    const rt = setupRuntimeDir("missing-adapter");
    const r = run(["validate", "--registry", join(fixtures, "registry-missing-adapter.yaml"),
      "--map", join(fixtures, "map-ok.yaml"), "--adapters", join(fixtures, "adapters-ok"), "--runtime", rt]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("S1")) return "应包含 S1 缺失 adapter";
    return null;
  },
});

// 3. skill path 错误 BLOCK
cases.push({
  id: "test-skill-path-error",
  run: () => {
    const rt = setupRuntimeDir("bad-path");
    const r = run(["validate", "--registry", join(fixtures, "registry-bad-path.yaml"),
      "--map", join(fixtures, "map-ok.yaml"), "--adapters", join(fixtures, "adapters-ok"), "--runtime", rt]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("S3")) return "应包含 S3 skill path 无效";
    return null;
  },
});

// 4. hash 变化检测
cases.push({
  id: "test-hash-change-detection",
  run: () => {
    const rt = setupRuntimeDir("hash-change");
    rmrf(rt);
    const tmpAdapters = join(outDir, "hash-adapters");
    rmrf(tmpAdapters);
    mkdirSync(tmpAdapters, { recursive: true });
    copyFileSync(join(fixtures, "adapters-ok", "usr-test-valid.yaml"), join(tmpAdapters, "usr-test-valid.yaml"));
    const ap = run(["apply", "--registry", join(fixtures, "registry-ok.yaml"),
      "--map", join(fixtures, "map-ok.yaml"), "--adapters", tmpAdapters, "--runtime", rt]);
    // 修改 adapter（仅追加注释，hash 变化但不影响 S1/S2/S3 语义）
    const p = join(tmpAdapters, "usr-test-valid.yaml");
    writeFileSync(p, readFileSync(p, "utf8") + "\n# hash-change-test-v1\n");
    const v = run(["validate", "--registry", join(fixtures, "registry-ok.yaml"),
      "--map", join(fixtures, "map-ok.yaml"), "--adapters", tmpAdapters, "--runtime", rt]);
    return { ap, v };
  },
  assert: (r) => {
    if (r.v.code !== 1) return `hash 变化后期望退出码 1，实际 ${r.v.code}`;
    if (!r.v.stdout.includes("S4")) return "应包含 S4 hash 变化";
    return null;
  },
});

// 5. 二次 sync 无变化（幂等）
cases.push({
  id: "test-second-sync-idempotent",
  run: () => {
    const rt = setupRuntimeDir("idempotent");
    rmrf(rt);
    run(["apply", "--registry", real.registry, "--map", real.map, "--adapters", real.adapters, "--runtime", rt]);
    const m1 = JSON.parse(readFileSync(join(rt, "runtime-manifest.json"), "utf8"));
    run(["apply", "--registry", real.registry, "--map", real.map, "--adapters", real.adapters, "--runtime", rt]);
    const m2 = JSON.parse(readFileSync(join(rt, "runtime-manifest.json"), "utf8"));
    const same = m1.skills.length === m2.skills.length &&
      m1.skills.every((a, i) => a.adapter_hash === m2.skills[i].adapter_hash && a.skill_hash === m2.skills[i].skill_hash);
    return { same };
  },
  assert: (r) => {
    if (!r.same) return "二次 apply 应产生相同 manifest（无变化）";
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
