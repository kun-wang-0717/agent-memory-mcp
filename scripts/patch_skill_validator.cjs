const fs = require("fs");
const base = "C:/Users/Admin/Projects/user-skills/skill-library/skill-creator-validator/";

// 1) validate_skill_structure.py: SG010 -> SG018
let p1 = base + "scripts/validate_skill_structure.py";
let s1 = fs.readFileSync(p1, "utf8").replace(/\r\n/g, "\n");
s1 = s1.replace('"""Skill Structure Validation（SG001 / SG002 / SG008 / SG010-信息）', '"""Skill Structure Validation（SG001 / SG002 / SG008 / SG018-信息）');
s1 = s1.replace(/\{ "rule": "SG010", "error": "SKILL.md 超 16KB/g, '{ "rule": "SG018", "error": "SKILL.md 超 16KB');
fs.writeFileSync(p1, s1, "utf8");
console.log("structure patched:", s1.includes('"SG018"'));

// 2) generate_skill_report.py: SG 范围 + code 段 review 清单
let p2 = base + "scripts/generate_skill_report.py";
let s2 = fs.readFileSync(p2, "utf8").replace(/\r\n/g, "\n");
s2 = s2.replace('"""Skill Validation Report + Governance Proposals（SG001-SG009 汇总）', '"""Skill Validation Report + Governance Proposals（SG001-SG018 汇总）');
s2 = s2.replace('- [ ] validation-report.json（SG001-SG009 明细）', '- [ ] validation-report.json（SG001-SG018 明细）');
s2 = s2.replace('- [ ] dependencies 为结构化 {skills, tools, mcp, external}', '- [ ] dependencies 为结构化 {skills, tools, mcp, external}；有脚本的技能声明 code 段（scripts/requirements/external_code）');
fs.writeFileSync(p2, s2, "utf8");
console.log("report patched:", s2.includes('SG001-SG018'));