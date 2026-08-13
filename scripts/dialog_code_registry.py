"""dialog_code_registry.py — 对话临时代码扫描/分类/登记（非技能代码治理）。

用途：对话过程中临时产生、未建技能的代码（散落在项目根目录的一次性脚本、
测试、备份、正式模块）也能被管理：分类看清现状 -> 登记可复用函数 -> 提示可清理。

分类规则（文件名启发式 + AST）：
  backup   : *.bak-* / *.bak.* / *_bak*           -> 迭代备份垃圾（可清理）
  oneoff   : close_*/fix_*/_chk_*/tmp_*/write_*    -> 一次性操作脚本
  test     : test_*.py / *_test.py                -> 测试脚本
  module   : 其余（有顶层函数、像正式模块）
  entry    : 有 main/argparse 的 module -> CLI 工具

用法：
  python -B -X utf8 scripts\\dialog_code_registry.py --workspace <dir> [--out <dir>]
"""
import argparse
import ast
import json
import re
import sys
from pathlib import Path

BACKUP_RE = re.compile(r"\.bak(?:\.|-|_)|_bak|~$", re.I)
ONEOFF_RE = re.compile(r"^(close|fix|chk|tmp|write|probe|patch|clean|reset|clear|rebuild|dump|test_run|_chk|_tmp)[_.-]", re.I)
TEST_RE = re.compile(r"^(test_|.*_test$)", re.I)


def classify(name: str):
    if BACKUP_RE.search(name):
        return "backup"
    if TEST_RE.search(name):
        return "test"
    if ONEOFF_RE.search(name):
        return "oneoff"
    return "module"


def extract_functions(path: Path):
    src = path.read_text(encoding="utf-8-sig", errors="replace")
    funcs = []
    try:
        tree = ast.parse(src)
    except SyntaxError as e:
        return funcs, "SyntaxError: %s" % e
    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            args = [a.arg for a in node.args.posonlyargs + node.args.args]
            if node.args.vararg:
                args.append("*" + node.args.vararg.arg)
            if node.args.kwarg:
                args.append("**" + node.args.kwarg.arg)
            doc = (ast.get_docstring(node) or "").strip()
            funcs.append({
                "name": node.name,
                "signature": "%s(%s)" % (node.name, ", ".join(args)),
                "doc": doc.splitlines()[0][:120] if doc else "",
                "line": node.lineno,
            })
    return funcs, None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workspace", required=True, help="要扫描的项目/工作区目录")
    ap.add_argument("--out", default="reports/dialog-code")
    ap.add_argument("--skip", default="node_modules,__pycache__,.git,venv,.venv,site-packages,dist,build,reports,logs,.idea,.vscode",
                    help="逗号分隔的跳过目录名")
    args = ap.parse_args()

    ws = Path(args.workspace).resolve()
    skip = {s.strip() for s in args.skip.split(",") if s.strip()}
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    files = []
    for p in ws.rglob("*"):
        if not p.is_file():
            continue
        is_py = p.suffix.lower() == ".py" or re.search(r"\.py\.bak", p.name, re.I) is not None
        if not is_py:
            continue
        if any(s in p.parts for s in skip):
            continue
        rel = str(p.relative_to(ws)).replace("\\", "/")
        cat = classify(p.name)
        funcs, err = extract_functions(p)
        files.append({"path": rel, "category": cat, "name": p.name,
                      "size": p.stat().st_size, "functions": funcs, "error": err})

    stats = {}
    for f in files:
        stats[f["category"]] = stats.get(f["category"], 0) + 1

    # 登记草稿：module + 部分 oneoff（有可复用函数的）值得登记
    registry = []
    for f in files:
        if f["category"] == "backup":
            continue
        reusable = [fn for fn in f["functions"] if fn["name"] != "main"]
        if not reusable:
            continue
        if f["category"] == "oneoff" and len(reusable) == 0:
            continue
        registry.append({
            "path": f["path"],
            "category": f["category"],
            "reusable_functions": len(reusable),
            "functions": reusable,
            "how": "python %s" % f["path"],
        })

    # 输出分类报告（人读）
    L = ["# 对话代码扫描报告 — %s" % ws.name, ""]
    L.append("| 分类 | 数量 | 说明 |")
    L.append("|---|---|---|")
    L.append("| module | %d | 正式模块/工具（建议登记） |" % stats.get("module", 0))
    L.append("| oneoff | %d | 一次性操作脚本（可登记后归档） |" % stats.get("oneoff", 0))
    L.append("| test | %d | 测试脚本（随模块管理） |" % stats.get("test", 0))
    L.append("| backup | %d | 迭代备份（删除前必须先确认 git 基线已提交；0 提交时删除不可恢复） |" % stats.get("backup", 0))
    L.append("")
    L.append("## 建议清理（backup）")
    L.append("")
    for f in files:
        if f["category"] == "backup":
            L.append("- `%s`" % f["path"])
    L.append("")
    L.append("## 建议登记（有可复用函数）")
    L.append("")
    L.append("| 路径 | 分类 | 可复用函数 | 首个函数 |")
    L.append("|---|---|---|---|")
    for r in registry:
        first = r["functions"][0]["name"] if r["functions"] else ""
        L.append("| `%s` | %s | %d | `%s` |" % (r["path"], r["category"], r["reusable_functions"], first))
    (out / ("%s.scan.md" % ws.name)).write_text("\n".join(L) + "\n", encoding="utf-8")

    # 输出 JSON（机读）
    data = {"workspace": str(ws), "files": files, "stats": stats,
            "registry_draft": registry, "cleanup_suggestions":
            [f["path"] for f in files if f["category"] == "backup"]}
    (out / ("%s.registry.json" % ws.name)).write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    print("workspace=%s  total=%d" % (ws.name, len(files)))
    for cat in ("module", "oneoff", "test", "backup"):
        n = stats.get(cat, 0)
        if n:
            print("  %-8s %d" % (cat, n))
    print("registry_draft=%d  cleanup_suggestions=%d" % (
        len(registry), len(data["cleanup_suggestions"])))
    for r in registry:
        print("  [%s] %s  (%d fns)" % (r["category"], r["path"], r["reusable_functions"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
