const fs = require("fs");
const p = "C:/Users/Admin/Projects/user-skills/skill-library/skill-creator-validator/scripts/validate_skill_yaml.py";
let s = fs.readFileSync(p, "utf8");
const old = 'has_deps = any(isinstance(s, dict) and s.get("deps") for s in scripts)';
const neu = 'has_deps = any(isinstance(s, dict) and s.get("deps") is not None for s in scripts)';
if (!s.includes(old)) { console.error("pattern not found"); process.exit(1); }
s = s.replace(old, neu);
fs.writeFileSync(p, s, "utf8");
console.log("patched SG011:", s.includes(neu));