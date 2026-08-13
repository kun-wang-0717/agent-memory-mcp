const fs = require("fs");
const p = "C:/Users/Admin/Projects/user-skills/skill-library/skill-creator-validator/scripts/validate_skill_structure.py";
let s = fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
s = s.replace('"rule": "SG010"', '"rule": "SG018"');
fs.writeFileSync(p, s, "utf8");
console.log("SG018 occurrences:", (s.match(/SG018/g) || []).length);