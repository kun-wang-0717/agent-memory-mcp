# -*- coding: utf-8 -*-
"""memory_forget.py — 遗忘调度（P5 前置-2 governance）。

对齐总纲 §6.4 / 选型报告 F3：Mem0 内置 expiration_date 到期不进召回、留档不删；
本脚本在其上做「按类型分级 TTL / 归档」的调度：扫描已过期记忆，dry-run 报告，
--apply 时把过期条目写入归档清单（不物理删除向量，保留可恢复）。

红线：遗忘调度仅本机人工 CLI，不暴露给 MCP（与 memory_delete/approve 同纪律）。

运行：python -B -X utf8 scripts\\memory_forget.py [--apply]
"""
import argparse
import datetime
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("HTTPS_PROXY", "http://127.0.0.1:7897")
os.environ.setdefault("HTTP_PROXY", "http://127.0.0.1:7897")
os.environ["MEM0_TELEMETRY"] = "False"
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

from mcp_server import config, schema  # noqa: E402
from mcp_server.store import MemoryStore  # noqa: E402


def scan_expired(store, today):
    rows = []
    for uid in [schema.SHARED_USER_ID, "self:codex", "self:claude",
                "self:opencode", "self:opencode-test", "self:unknown"]:
        try:
            res = store.memory.get_all(filters={"user_id": uid}, top_k=100000,
                                       show_expired=True)
        except Exception:
            continue
        for hit in res.get("results") or []:
            meta = hit.get("metadata") or {}
            exp = hit.get("expiration_date") or meta.get("expiration_date")
            if not exp:
                continue
            exp_s = str(exp)[:10]
            if exp_s < today:
                rows.append({
                    "item_id": meta.get("item_id"),
                    "memory_id": hit.get("id"),
                    "expiration_date": exp_s,
                    "content": (hit.get("memory") or "")[:100],
                    "memory_type": meta.get("memory_type"),
                    "scope": meta.get("scope"),
                    "source": meta.get("source"),
                })
    return rows


def main():
    ap = argparse.ArgumentParser(description="遗忘调度：扫描已过期记忆并归档")
    ap.add_argument("--apply", action="store_true", help="写归档清单（默认 dry-run 只报告）")
    args = ap.parse_args()

    store = MemoryStore(data_dir=config.DATA_DIR)
    today = datetime.date.today().isoformat()
    expired = scan_expired(store, today)
    store.close()

    report = {
        "generated": datetime.datetime.now().isoformat(timespec="seconds"),
        "today": today,
        "expired_count": len(expired),
        "expired": expired,
    }

    out_dir = config.DATA_DIR / "forget"
    if args.apply:
        out_dir.mkdir(parents=True, exist_ok=True)
        path = out_dir / ("archive-%s.json" % today)
        path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        print("归档清单已写入: %s" % path)

    print(json.dumps({"expired_count": len(expired)}, ensure_ascii=False))
    for r in expired:
        print("  [expired] %s %s %s" % (r["expiration_date"], r["item_id"], r["content"][:50]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
