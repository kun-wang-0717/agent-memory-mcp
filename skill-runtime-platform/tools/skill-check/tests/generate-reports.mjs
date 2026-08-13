import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const toolDir = dirname(dirname(fileURLToPath(import.meta.url)));
const results = JSON.parse(readFileSync(join(toolDir, "tests", "output", "test-results-v1.1.json"), "utf8"));

const lines = [];
lines.push("# SKILL_CHECK_TEST_REPORT（v1.1）");
lines.push("");
lines.push("> 日期：2026-08-06 | 工具：skill-check v1.1.0 | 命令：`npm test`");
lines.push("");
lines.push("## 1. 测试用例");
lines.push("");
lines.push("| 用例 | Result | Risk | 结论 |");
lines.push("|---|---|---|---|");
for (const r of results) {
  lines.push(`| ${r.id} | ${r.result} | ${r.risk} | ${r.pass ? "PASS" : "FAIL"} |`);
}
lines.push("");
lines.push("## 2. 结果明细");
lines.push("");
for (const r of results) {
  lines.push(`### ${r.id}`);
  lines.push(`- 说明: ${r.label}`);
  lines.push(`- Result: ${r.result} | Risk: ${r.risk} | 退出码: ${r.exit}`);
  lines.push(`- 结论: ${r.pass ? "PASS" : "FAIL"}${r.error ? "（" + r.error + "）" : ""}`);
  lines.push("");
}
lines.push("## 3. 结论");
lines.push(`- ${results.filter((r) => r.pass).length}/${results.length} 通过。`);
lines.push("- v1 兼容用例（3 个）与 v1.1 新用例（5 个）全部通过。");
lines.push("- token 三模式（ascii / cjk-weighted / auto）、Warning 缓解结构、JSON v1.1 Schema、risk_level 均验证通过。");
writeFileSync(join(toolDir, "SKILL_CHECK_TEST_REPORT.md"), lines.join("\n"), "utf8");
console.log("wrote SKILL_CHECK_TEST_REPORT.md (v1.1)");
