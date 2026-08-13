#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""三合一治理巡检：audit（代码资产）+ capability check（能力登记）+ dialog scan（对话临时代码）。

用法:
  python -B -X utf8 scripts/code_governance_check.py \
      --library <skill-library> \
      [--dialog-workspace <dir> ...] \
      [--out <reports/governance-check>] \
      [--strict-doc]

一次执行三个子巡检并聚合摘要：
  1. code_asset_audit.py            -> 代码资产（引用/漂移/绝对路径/干扰面/复用）
  2. generate_capability_index.py --check -> 能力登记完整性（total_missing/total_stale）
  3. dialog_code_registry.py        -> 对话临时代码登记草稿（每个 --dialog-workspace 一次）

退出码：0=全部通过；1=任一子巡检发现问题（报告仍生成）。
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent


def run(cmd):
    """运行子命令，返回 (exit_code, stdout_text)。"""
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    return r.returncode, (r.stdout or "") + ("\n" + r.stderr if r.stderr else "")


def parse_audit(out_text):
    metrics = {}
    for line in out_text.splitlines():
        m = re.match(r"^([a-z_]+)=(\d+)$", line.strip())
        if m:
            metrics[m.group(1)] = int(m.group(2))
    problems = metrics.get("script_refs_missing", 0) \
        + metrics.get("pycache_leaks", 0) \
        + metrics.get("skills_with_scripts_but_no_requirements", 0) \
        + metrics.get("doc_drift", 0) \
        + metrics.get("hardcoded_abs_paths", 0) \
        + metrics.get("interference_review", 0)
    return metrics, problems


def parse_capability(out_text):
    total_missing = total_stale = None
    for line in out_text.splitlines():
        m = re.match(r"^registration:\s*total_missing=(\d+)\s*total_stale=(\d+)", line.strip())
        if m:
            total_missing, total_stale = int(m.group(1)), int(m.group(2))
    return {"total_missing": total_missing, "total_stale": total_stale}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--library", required=True, help="技能中央库根目录")
    ap.add_argument("--dialog-workspace", action="append", default=[],
                    help="对话临时代码工作区（可多次传入）")
    ap.add_argument("--out", default="reports/governance-check")
    ap.add_argument("--strict-doc", action="store_true",
                    help="传递给 audit：把文档脚本引用漂移升级为问题")
    args = ap.parse_args()

    lib = Path(args.library).resolve()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    py = sys.executable

    results = {}
    failed = False

    # 1) 代码资产 audit
    audit_cmd = [py, "-B", "-X", "utf8", str(SCRIPTS / "code_asset_audit.py"),
                 "--library", str(lib), "--out", str(out / "audit")]
    if args.strict_doc:
        audit_cmd.append("--strict-doc")
    rc, text = run(audit_cmd)
    audit_metrics, audit_problems = parse_audit(text)
    results["audit"] = {"exit": rc, "metrics": audit_metrics,
                        "problems": audit_problems, "summary_file": str(out / "audit" / "code-audit-summary.txt")}
    if rc != 0 or audit_problems:
        failed = True

    # 2) 能力登记完整性
    cap_cmd = [py, "-B", "-X", "utf8", str(SCRIPTS / "generate_capability_index.py"),
               "--library", str(lib), "--out", str(out / "capability"), "--check"]
    rc, text = run(cap_cmd)
    cap = parse_capability(text)
    cap["exit"] = rc
    results["capability"] = cap
    if cap.get("total_missing") not in (0, None) or cap.get("total_stale") not in (0, None):
        failed = True

    # 3) 对话临时代码登记草稿
    dialog = {}
    for ws in args.dialog_workspace:
        name = Path(ws).name or "workspace"
        ws_out = out / "dialog" / name
        dcmd = [py, "-B", "-X", "utf8", str(SCRIPTS / "dialog_code_registry.py"),
                "--workspace", ws, "--out", str(ws_out)]
        rc, text = run(dcmd)
        drafts = list(ws_out.glob("*.registry.json"))
        dialog[name] = {"exit": rc, "workspace": ws, "draft_count": len(drafts),
                        "drafts": [p.name for p in drafts]}
        if rc != 0:
            failed = True
    results["dialog"] = dialog

    (out / "governance-check.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")

    L = []
    am = results["audit"]["metrics"]
    L.append("governance_check: %s" % ("FAIL" if failed else "PASS"))
    L.append("  audit: exit=%d problems=%d" % (results["audit"]["exit"], audit_problems))
    for k in ("skills_with_scripts", "total_scripts", "script_refs_missing",
              "cross_skill_refs", "external_script_refs", "pycache_leaks",
              "hardcoded_abs_paths", "skills_with_scripts_but_no_requirements",
              "doc_drift", "interference_review", "interference_intentional",
              "reuse_intra_clusters", "reuse_cross_clusters"):
        if k in am:
            L.append("    %s=%d" % (k, am[k]))
    L.append("  capability: total_missing=%s total_stale=%s"
             % (results["capability"].get("total_missing"),
                results["capability"].get("total_stale")))
    for name, d in dialog.items():
        L.append("  dialog[%s]: drafts=%d exit=%d" % (name, d["draft_count"], d["exit"]))
    (out / "governance-check-summary.txt").write_text("\n".join(L) + "\n", encoding="utf-8")
    print("\n".join(L))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())