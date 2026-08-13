"""generate_capability_index.py — 生成技能"已实现功能索引"（函数级能力清单）。

目的：让技能在执行时"知道自己已实现过什么"，命中直接复用，避免每次临时重构。
- 从 scripts/*.py 用 AST 提取顶层函数（签名 + docstring 首行）
- 对照 code_asset_audit.REUSE_REGISTRY 给函数打"可复用登记"标记
- 检测技能内同名函数重复（提示收敛）
- 输出 capability-index/<skill>.md（人读）+ capability-index.json（机读）

用法：
  python -B -X utf8 scripts\generate_capability_index.py --library <skill-library> [--skill <name>] [--out <dir>]
"""
import argparse
import ast
import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

try:
    import yaml
except ImportError:
    yaml = None

try:
    from code_asset_audit import REUSE_REGISTRY
except Exception:
    REUSE_REGISTRY = []

# 同名函数出现在多个脚本 -> 技能内重复（提示收敛，并标注首个出现为候选主实现）
def extract_script(path: Path):
    src = path.read_text(encoding="utf-8-sig")
    info = {"path": str(path.relative_to(path.parents[1])).replace("\\", "/"),
            "lines": len(src.splitlines()),
            "functions": [], "entry": False, "error": None}
    try:
        tree = ast.parse(src)
    except SyntaxError as e:
        info["error"] = "SyntaxError: %s" % e
        return info
    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            args = []
            for a in node.args.posonlyargs + node.args.args:
                args.append(a.arg)
            if node.args.vararg:
                args.append("*" + node.args.vararg.arg)
            if node.args.kwarg:
                args.append("**" + node.args.kwarg.arg)
            doc = (ast.get_docstring(node) or "").strip()
            first = doc.splitlines()[0][:140] if doc else ""
            info["functions"].append({
                "name": node.name,
                "signature": "%s(%s)" % (node.name, ", ".join(args)),
                "doc": first,
                "line": node.lineno,
            })
    info["entry"] = ("ArgumentParser" in src or "argparse" in src
                     or re.search(r"if\s+__name__\s*==\s*['\"]__main__['\"]", src) is not None
                     or any(f["name"] == "main" for f in info["functions"]))
    return info


def tag_reuse(fn_signature):
    hits = []
    hay = "def " + fn_signature
    for reg in REUSE_REGISTRY:
        for p in reg["patterns"]:
            try:
                pat = re.compile(p, re.I)
            except re.error:
                continue
            if pat.search(hay):
                hits.append(reg["id"])
                break
    return hits


def load_registered_capabilities(skill_dir: Path):
    """读取 skill.yaml code.capabilities 登记表。返回 {skill: {fn_name: entry}}。"""
    yp = skill_dir / "skill.yaml"
    if yaml is None or not yp.exists():
        return {}
    try:
        data = yaml.safe_load(yp.read_text(encoding="utf-8-sig"))
    except Exception:
        return {}
    caps = ((data or {}).get("dependencies", {}).get("code", {}) or {}).get("capabilities", []) or []
    out = {}
    for c in caps:
        if not isinstance(c, dict):
            continue
        fn = c.get("function") or c.get("id")
        if fn:
            out[fn] = c
    return out


def _is_external_cap(entry):
    """external: true（MCP 桥接等跨项目能力，entry 指向仓库外）不参与本地 stale 判定。"""
    if not isinstance(entry, dict):
        return False
    if entry.get("external"):
        return True
    md = entry.get("metadata")
    return isinstance(md, dict) and bool(md.get("external"))


def check_registration(skill_dir: Path, scripts: list):
    """登记完整性：实际函数 vs 已登记。返回 (missing, stale, registered_count)。"""
    registered = load_registered_capabilities(skill_dir)
    actual = {}
    for sc in scripts:
        for f in sc["functions"]:
            if f["name"] == "main" or f["name"].startswith("_"):
                continue  # main 与 _ 私有辅助函数不强制登记（与 SG019 一致）
            actual.setdefault(f["name"], []).append(sc["path"])
    missing = []
    for name, locs in sorted(actual.items()):
        if name not in registered:
            missing.append({"function": name, "in_scripts": locs})
    stale = []
    for name, entry in sorted(registered.items()):
        if name.startswith("_"):
            continue  # _ 私有辅助函数不强制登记（与 missing 方向 / SG019 一致），不判 stale
        if name not in actual and not _is_external_cap(entry):
            stale.append({"function": name, "entry": entry.get("entry", "")})
    return missing, stale, len(registered)


def render_registration_draft(skill: str, scripts: list, tagged: dict) -> str:
    """补登记草稿：全部可复用函数（排除 main），含复用标记，purpose 留空待人工补。"""
    L = ["# %s — code.capabilities 补登记草稿（人工确认后并入 skill.yaml）" % skill, ""]
    L.append("# 由 generate_capability_index.py 自动生成；purpose 需补一句用途；")
    L.append("# 同名函数出现在多个脚本的，收敛后再指向 canonical 实现。")
    L.append("capabilities:")
    seen = set()
    for sc in scripts:
        for f in sc["functions"]:
            if f["name"] == "main" or f["name"] in seen:
                continue
            seen.add(f["name"])
            tags = ",".join(tagged.get(f["signature"], []))
            L.append("  - id: %s" % f["name"])
            L.append("    entry: %s" % sc["path"])
            L.append("    function: %s" % f["name"])
            L.append('    signature: "%s"' % f["signature"])
            L.append('    purpose: ""   # TODO 补一句用途')
            if tags:
                L.append("    reuse: %s" % tags)
            L.append("    added: 2026-08-12")
            L.append("")
    return "\n".join(L) + "\n"


def render_check_md(skill: str, missing: list, stale: list) -> str:
    L = ["# %s — 能力登记检查" % skill, ""]
    if not missing and not stale:
        L.append("✅ 全部已实现功能已登记。")
        return "\n".join(L) + "\n"
    if missing:
        L.append("## 未登记（新建后用完即丢的高危项，请登记到 skill.yaml code.capabilities）")
        L.append("")
        L.append("| 函数 | 所在脚本 |")
        L.append("|---|---|")
        for m in missing:
            L.append("| `%s` | %s |" % (m["function"], "、".join(m["in_scripts"])))
        L.append("")
    if stale:
        L.append("## 登记过期（已登记但脚本中已不存在）")
        L.append("")
        L.append("| 函数 | 登记 entry |")
        L.append("|---|---|")
        for s in stale:
            L.append("| `%s` | %s |" % (s["function"], s["entry"]))
        L.append("")
    return "\n".join(L) + "\n"


def render_skill_md(skill: str, scripts: list, duplicates: dict, tagged: dict) -> str:
    L = []
    L.append("# %s — 已实现功能索引" % skill)
    L.append("")
    L.append("> 执行本技能需要某个功能时，**先查本表**：命中即直接调用/import 对应脚本里的函数，**不要重新实现**。")
    L.append("> 本文件由 `generate_capability_index.py` 从脚本 AST 自动生成草稿；人工确认后随技能维护。")
    L.append("")
    if duplicates:
        L.append("## ⚠ 技能内重复实现（建议收敛到一个公共位置）")
        L.append("")
        for name, locs in sorted(duplicates.items()):
            L.append("- `%s` 出现在：%s" % (name, "、".join(locs)))
        L.append("")
    for sc in scripts:
        rel = sc["path"]
        L.append("## %s%s" % (rel, "（CLI 入口）" if sc["entry"] else ""))
        L.append("")
        if sc["error"]:
            L.append("> 解析失败：%s" % sc["error"])
            L.append("")
            continue
        if not sc["functions"]:
            L.append("（无可复用函数，仅作 CLI 入口）")
            L.append("")
            continue
        L.append("| 函数 | 签名 | 用途 | 复用登记 |")
        L.append("|---|---|---|---|")
        for f in sc["functions"]:
            if f["name"] == "main":
                continue
            tags = ",".join(tagged.get(f["signature"], []))
            doc = (f["doc"] or "—").replace("|", "/")
            L.append("| `%s` | `%s` | %s | %s |" % (f["name"], f["signature"], doc, tags or "—"))
        L.append("")
    return "\n".join(L)
def render_code_index(skill: str, registered: dict, scripts: list, missing: list, duplicates: dict) -> str:
    """渲染 CODE_INDEX.md（人读层）：以 code.capabilities 登记为准，AST 实际函数为参照。"""
    L = []
    L.append('# %s - 已实现功能索引（CODE_INDEX）' % skill)
    L.append('')
    L.append('> 执行本技能需要某个功能时，**先查本表**：命中即直接调用/import 对应脚本里的函数，**不要重新实现**。')
    L.append('> 权威登记：`skill.yaml` -> `dependencies.code.capabilities`；本文件由治理工具自动生成，**禁止手工修改**。')
    L.append('')
    by_entry = {}
    for cap in registered.values():
        if isinstance(cap, dict):
            by_entry.setdefault(cap.get('entry') or '?', []).append(cap)
    if by_entry:
        L.append('## 能力清单（按入口脚本分组）')
        L.append('')
        for entry in sorted(by_entry):
            caps = sorted(by_entry[entry], key=lambda c: (c.get('id') or c.get('function') or ''))
            L.append('### %s' % entry)
            L.append('')
            L.append('| 功能 ID | 函数 | 签名 | 用途 | 复用登记 | 登记日期 |')
            L.append('|---|---|---|---|---|---|')
            for cap in caps:
                fid = cap.get('id') or ''
                fn = cap.get('function') or fid
                sig = (cap.get('signature') or '').replace('|', '/')
                purpose = (cap.get('purpose') or '').replace('|', '/')
                reuse = cap.get('reuse') or '-'
                added = cap.get('added') or '-'
                L.append('| `%s` | `%s` | `%s` | %s | %s | %s |' % (fid, fn, sig, purpose, reuse, added))
            L.append('')
    else:
        L.append('（无已登记能力）')
        L.append('')
    if missing:
        L.append('## ⚠ 已实现但未登记（请走变更提案补登记，SG019 关注）')
        L.append('')
        L.append('| 函数 | 所在脚本 |')
        L.append('|---|---|')
        for m in missing:
            L.append('| `%s` | %s |' % (m['function'], '、'.join(m['in_scripts'])))
        L.append('')
    if duplicates:
        L.append('## ⚠ 技能内重复实现（建议收敛）')
        L.append('')
        for name, locs in sorted(duplicates.items()):
            L.append('- `%s` 出现在：%s' % (name, '、'.join(locs)))
        L.append('')
    return '\n'.join(L) + '\n'


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--library", required=True)
    ap.add_argument("--skill", default="")
    ap.add_argument("--out", default="reports/capability-index")
    ap.add_argument("--check", action="store_true",
                    help="登记完整性检查：对比实际函数 vs skill.yaml code.capabilities 登记")
    ap.add_argument("--draft-registration", action="store_true",
                    help="生成补登记草稿 <skill>.capabilities.yaml（函数名/签名/entry 自动填充，purpose 待人工补）")
    ap.add_argument("--code-index", action="store_true",
                    help="渲染 CODE_INDEX.md 到各技能根目录（人读层，基于已登记 capabilities + AST）")
    args = ap.parse_args()
    lib = Path(args.library).resolve()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    skills = sorted(d for d in lib.iterdir()
                    if d.is_dir() and (d / "SKILL.md").exists()
                    and (args.skill == "" or d.name == args.skill))

    summary = {"skills": [], "total_scripts": 0, "total_functions": 0,
               "reuse_tagged_functions": 0, "intra_duplicates": {}}
    all_json = {}
    for sd in skills:
        py_files = []
        for sub in ("scripts", "references"):
            d = sd / sub
            if d.is_dir():
                py_files += sorted(d.glob("*.py"))
        py_files = sorted(p for p in py_files if "tests" not in p.parts)
        if not py_files:
            continue
        scripts = [extract_script(p) for p in py_files]
        # 技能内同名函数重复
        name_locs = defaultdict(list)
        for sc in scripts:
            for f in sc["functions"]:
                name_locs[f["name"]].append(sc["path"])
        duplicates = {n: locs for n, locs in name_locs.items() if len(locs) >= 2 and n != "main"}
        # reuse 标记
        tagged = {}
        for sc in scripts:
            for f in sc["functions"]:
                if f["name"] == "main":
                    continue
                tags = tag_reuse(f["signature"])
                if tags:
                    tagged[f["signature"]] = tags
                    summary["reuse_tagged_functions"] += 1
        md = render_skill_md(sd.name, scripts, duplicates, tagged)
        (out / ("%s.md" % sd.name)).write_text(md, encoding="utf-8")
        all_json[sd.name] = {"scripts": scripts, "duplicates": duplicates,
                             "reuse_tags": {k: v for k, v in tagged.items()}}
        if args.draft_registration:
            (out / ("%s.capabilities.yaml" % sd.name)).write_text(
                render_registration_draft(sd.name, scripts, tagged), encoding="utf-8")
        if args.code_index:
            missing, stale, nreg = check_registration(sd, scripts)
            (sd / 'CODE_INDEX.md').write_text(
                render_code_index(sd.name, load_registered_capabilities(sd), scripts, missing, duplicates),
                encoding='utf-8')
        if args.check:
            missing, stale, nreg = check_registration(sd, scripts)
            (out / ("%s.check.md" % sd.name)).write_text(
                render_check_md(sd.name, missing, stale), encoding="utf-8")
            all_json[sd.name]["registration"] = {
                "registered": nreg, "missing": missing, "stale": stale}
        summary["skills"].append(sd.name)
        summary["total_scripts"] += len(scripts)
        summary["total_functions"] += sum(len(s["functions"]) for s in scripts)
        summary["intra_duplicates"][sd.name] = duplicates
    (out / "capability-index.json").write_text(
        json.dumps(all_json, ensure_ascii=False, indent=2), encoding="utf-8")
    print("skills=%d total_scripts=%d total_functions=%d reuse_tagged=%d" % (
        len(summary["skills"]), summary["total_scripts"],
        summary["total_functions"], summary["reuse_tagged_functions"]))
    for sd, dups in summary["intra_duplicates"].items():
        if dups:
            print("  [!] %s intra-duplicates: %s" % (sd, {k: v for k, v in dups.items()}))
    if args.check:
        total_missing = sum(len(v.get("registration", {}).get("missing", []))
                            for v in all_json.values())
        total_stale = sum(len(v.get("registration", {}).get("stale", []))
                          for v in all_json.values())
        print("registration: total_missing=%d total_stale=%d" % (total_missing, total_stale))
        for sd, v in all_json.items():
            reg = v.get("registration", {})
            if reg.get("missing"):
                print("  [missing] %s: %d unregistered" % (sd, len(reg["missing"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
