import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { createHash as hashFile } from "node:crypto";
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

function rmrf(p) {
  if (existsSync(p)) rmSync(p, { recursive: true, force: true });
}

function sha256(p) {
  return hashFile("sha256").update(readFileSync(p)).digest("hex");
}

function sha256Or(p, fallback) {
  try {
    return sha256(p);
  } catch {
    return fallback;
  }
}

const skillFixture = join(fixtures, "skills", "test-valid");
const adapterFixture = join(fixtures, "adapters", "usr-test-valid.yaml");

function buildRuntime(rtDir, entries) {
  rmrf(rtDir);
  mkdirSync(join(rtDir, "agents"), { recursive: true });
  mkdirSync(join(rtDir, "adapters"), { recursive: true });
  const skills = [];
  for (const e of entries) {
    const agentDir = join(rtDir, "agents", e.agent_type);
    mkdirSync(agentDir, { recursive: true });
    writeFileSync(join(agentDir, `${e.skill_id}.yaml`), `skill_id: ${e.skill_id}\nagent_type: ${e.agent_type}\n`);
    copyFileSync(adapterFixture, join(rtDir, "adapters", `${e.skill_id}.yaml`));
    const adapterHash = sha256(join(rtDir, "adapters", `${e.skill_id}.yaml`));
    const skillHash = sha256Or(join(e.skill_path, "SKILL.md"), "fixture-skill-hash");
    skills.push({
      skill_id: e.skill_id,
      name: e.name,
      agent_type: e.agent_type,
      skill_path: e.skill_path,
      adapter_hash: e.adapter_hash ?? adapterHash,
      skill_hash: e.skill_hash ?? skillHash,
      deployment_status: "approved",
      synced_at: "2026-08-06T00:00:00.000Z",
    });
  }
  const manifest = { runtime_version: "1.0.0", generated_at: "2026-08-06T00:00:00.000Z", skills };
  const mp = join(rtDir, "runtime-manifest.json");
  writeFileSync(mp, JSON.stringify(manifest, null, 2));
  return mp;
}

const cases = [];

// 1. 基本加载 PASS（utility 1 + research 1，正常 skill）
cases.push({
  id: "test-load-ok",
  run: () => {
    const rt = join(outDir, "load-ok");
    const mp = buildRuntime(rt, [
      { skill_id: "usr-test-valid", name: "test-valid", agent_type: "utility-agent", skill_path: skillFixture },
      { skill_id: "usr-test-research", name: "test-research", agent_type: "research-agent", skill_path: skillFixture },
    ]);
    const r = run(["load", "--manifest", mp, "--runtime-dir", rt, "--output", join(rt, "loaded.json")]);
    const loaded = JSON.parse(readFileSync(join(rt, "loaded.json"), "utf8"));
    return { r, loaded };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `期望退出码 0，实际 ${r.r.code}: ${r.r.stdout}`;
    if (r.loaded.skills_loaded !== 2) return `期望 2 loaded，实际 ${r.loaded.skills_loaded}`;
    if (r.loaded.groups["utility-agent"] !== 1 || r.loaded.groups["research-agent"] !== 1) return "分组错误";
    return null;
  },
});

// 2. 缺失 skill 路径 BLOCK
cases.push({
  id: "test-missing-skill",
  run: () => {
    const rt = join(outDir, "missing-skill");
    const mp = buildRuntime(rt, [
      { skill_id: "usr-test-valid", name: "test-valid", agent_type: "utility-agent", skill_path: join(outDir, "no-such-skill") },
    ]);
    const r = run(["load", "--manifest", mp, "--runtime-dir", rt, "--output", join(rt, "loaded.json")]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("MISSING_SKILL")) return "应包含 MISSING_SKILL";
    return null;
  },
});

// 3. 缺失 adapter BLOCK
cases.push({
  id: "test-missing-adapter",
  run: () => {
    const rt = join(outDir, "missing-adapter");
    rmrf(rt);
    mkdirSync(join(rt, "agents", "utility-agent"), { recursive: true });
    mkdirSync(join(rt, "adapters"), { recursive: true });
    const skillPath = skillFixture;
    writeFileSync(join(rt, "agents", "utility-agent", "usr-test-valid.yaml"), "skill_id: usr-test-valid\n");
    const manifest = {
      runtime_version: "1.0.0",
      generated_at: "2026-08-06T00:00:00.000Z",
      skills: [{ skill_id: "usr-test-valid", name: "test-valid", agent_type: "utility-agent", skill_path: skillPath, adapter_hash: "a", skill_hash: "b", deployment_status: "approved", synced_at: "2026-08-06T00:00:00.000Z" }],
    };
    const mp = join(rt, "runtime-manifest.json");
    writeFileSync(mp, JSON.stringify(manifest, null, 2));
    const r = run(["load", "--manifest", mp, "--runtime-dir", rt, "--output", join(rt, "loaded.json"), "--expect-18"]);
    return r;
  },
  assert: (r) => {
    if (r.code !== 2) return `期望退出码 2，实际 ${r.code}`;
    if (!r.stdout.includes("MISSING_ADAPTER")) return "应包含 MISSING_ADAPTER";
    return null;
  },
});

// 4. 真实 18 技能加载（runtime/ 由 skill-sync 生成）
cases.push({
  id: "test-real-18-load",
  run: () => {
    const rt = "C:/Users/Admin/Projects/user-skills/runtime";
    const mp = join(rt, "runtime-manifest.json");
    const out = join(outDir, "real-loaded.json");
    const r = run(["load", "--manifest", mp, "--runtime-dir", rt, "--output", out, "--expect-18"]);
    const loaded = JSON.parse(readFileSync(out, "utf8"));
    return { r, loaded };
  },
  assert: (r) => {
    if (r.r.code !== 0) return `期望退出码 0，实际 ${r.r.code}: ${r.r.stdout}`;
    if (r.loaded.skills_loaded !== 18) return `期望 18 loaded，实际 ${r.loaded.skills_loaded}`;
    if (r.loaded.groups["research-agent"] !== 9 || r.loaded.groups["utility-agent"] !== 6 ||
        r.loaded.groups["media-agent"] !== 2 || r.loaded.groups["automation-agent"] !== 1) {
      return `分组错误: ${JSON.stringify(r.loaded.groups)}`;
    }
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
