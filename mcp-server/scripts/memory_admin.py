# -*- coding: utf-8 -*-
"""memory_admin.py — 本机人工治理 CLI（P4 基础）。

红线（总纲 §1.4 / ADR-4 / D2）：
- 审批/删除不暴露给 agent（MCP 无 memory_delete / approve 工具），仅本机人工 CLI 可调用。
- approve / reject 只更新 mcp-server/proposals/*.json 的 status + audit，绝不直接写中央库；
  审批通过后输出「待人工应用」指令（由 skill-runtime-platform / apply_capability_registration 执行）。
- memory-delete 仅删本地 Mem0 单条记忆（按 item_id），不触碰中央库 / registry。

用法（POC venv）：
  python -B -X utf8 scripts\memory_admin.py list
  python -B -X utf8 scripts\memory_admin.py show CCP-20260812-001
  python -B -X utf8 scripts\memory_admin.py approve CCP-20260812-001 [--note "..."]
  python -B -X utf8 scripts\memory_admin.py reject CCP-20260812-001 [--reason "..."]
  python -B -X utf8 scripts\memory_admin.py memory-delete <item_id>
"""
import argparse
import datetime
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("HTTPS_PROXY", "http://127.0.0.1:7897")
os.environ.setdefault("HTTP_PROXY", "http://127.0.0.1:7897")
os.environ["MEM0_TELEMETRY"] = "False"
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

from mcp_server import config  # noqa: E402


def _now():
    return datetime.datetime.now().isoformat(timespec="seconds")


PROPOSALS_DIR = Path(os.environ.get("MEMORY_MCP_PROPOSALS", str(config.PROPOSALS_DIR)))


def _proposal_path(pid):
    return PROPOSALS_DIR / ("%s.json" % pid)


def _load(pid):
    p = _proposal_path(pid)
    if not p.exists():
        sys.exit("proposal not found: %s" % pid)
    return p, json.loads(p.read_text(encoding="utf-8"))


def _list():
    props = []
    for p in sorted(PROPOSALS_DIR.glob("CCP-*.json")):
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
            props.append({
                "proposal_id": d.get("proposal_id"), "status": d.get("status"),
                "created_at": d.get("created_at"), "updated_at": d.get("updated_at"),
                "agent_id": d.get("agent_id"),
                "capability_id": (d.get("capability") or {}).get("id"),
                "skill": (d.get("capability") or {}).get("skill"),
            })
        except Exception:
            continue
    print(json.dumps({"count": len(props), "proposals": props}, ensure_ascii=False, indent=2))
    return 0


def _show(pid):
    p, d = _load(pid)
    print(json.dumps(d, ensure_ascii=False, indent=2))
    return 0


def _approve(pid, note):
    p, d = _load(pid)
    if d.get("status") == "approved":
        print("already approved: %s" % pid)
        return 0
    d["status"] = "approved"
    d["updated_at"] = _now()
    d["decided_at"] = _now()
    d["decided_by"] = "human"
    d["approve_note"] = note or "本机人工审批通过"
    d.setdefault("audit", []).append({
        "at": _now(), "action": "approve", "by": "human", "note": note or "",
    })
    p.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "ok": True, "proposal_id": pid, "status": "approved",
        "next": "待人工应用：将 capability 写入 skill.yaml code.capabilities 并 git push "
                "（skill-runtime-platform / scripts/apply_capability_registration.py），"
                "再由平台标记 applied。MCP 不直接写中央库。",
    }, ensure_ascii=False, indent=2))
    return 0


def _reject(pid, reason):
    p, d = _load(pid)
    if d.get("status") == "rejected":
        print("already rejected: %s" % pid)
        return 0
    d["status"] = "rejected"
    d["updated_at"] = _now()
    d["decided_at"] = _now()
    d["decided_by"] = "human"
    d["reject_reason"] = reason or "本机人工驳回"
    d.setdefault("audit", []).append({
        "at": _now(), "action": "reject", "by": "human", "note": reason or "",
    })
    p.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"ok": True, "proposal_id": pid, "status": "rejected",
                      "detail": "提案已标记 rejected，不写入中央库。"}, ensure_ascii=False, indent=2))
    return 0


def _memory_delete(item_id):
    """仅删本地 Mem0 单条记忆（按 item_id），不触碰中央库。"""
    from mcp_server.store import MemoryStore
    store = MemoryStore(data_dir=config.DATA_DIR)
    res = store.delete(item_id)
    store.close()
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0 if res.get("ok") else 2


def main():
    ap = argparse.ArgumentParser(description="Agent Memory MCP 本机人工治理 CLI")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list", help="列出全部 capability 提案")
    p_show = sub.add_parser("show", help="查看单个提案")
    p_show.add_argument("proposal_id")
    p_appr = sub.add_parser("approve", help="审批通过（仅改提案状态，不写中央库）")
    p_appr.add_argument("proposal_id")
    p_appr.add_argument("--note", default="")
    p_rej = sub.add_parser("reject", help="驳回提案（仅改提案状态，不写中央库）")
    p_rej.add_argument("proposal_id")
    p_rej.add_argument("--reason", default="")
    p_del = sub.add_parser("memory-delete", help="删除本地单条记忆（item_id）")
    p_del.add_argument("item_id")
    args = ap.parse_args()

    if args.cmd == "list":
        return _list()
    if args.cmd == "show":
        return _show(args.proposal_id)
    if args.cmd == "approve":
        return _approve(args.proposal_id, args.note)
    if args.cmd == "reject":
        return _reject(args.proposal_id, args.reason)
    if args.cmd == "memory-delete":
        return _memory_delete(args.item_id)
    ap.error("unknown command")
    return 2


if __name__ == "__main__":
    sys.exit(main())
