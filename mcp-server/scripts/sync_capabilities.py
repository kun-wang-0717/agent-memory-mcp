# -*- coding: utf-8 -*-
"""sync_capabilities.py — 中央库 skill.yaml ↔ Mem0 declarative 能力条目增量同步。

设计（docs/统一管理闭环梳理与增量同步实施方案.md §3）：
- 中央库 skill.yaml 为唯一权威，Mem0 declarative 能力条目 = 派生索引；
- 稳定对账锚点 = (skill, capability_id)（metadata.skill + metadata.capability_id，不改 make_id）；
- 三路对账：新增（add）/ 更新（content 变化 → 删旧建新）/ 删除（中央库已删 → delete）；
- 写操作只走本机 CLI（不暴露给 agent，符合审批/删除红线）；
- 幂等：可重复执行。

用法：
  python -B -X utf8 scripts/sync_capabilities.py            # dry-run 预览差异
  python -B -X utf8 scripts/sync_capabilities.py --apply    # 执行写入
  python -B -X utf8 scripts/sync_capabilities.py --skill ict-analysis --apply
退出码：0 = 成功（含存在差异但已处理）；2 = 参数/运行时错误。
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("HTTPS_PROXY", "http://127.0.0.1:7897")
os.environ.setdefault("HTTP_PROXY", "http://127.0.0.1:7897")
os.environ["MEM0_TELEMETRY"] = "False"
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

from mcp_server import config, schema  # noqa: E402
from mcp_server.store import MemoryStore  # noqa: E402


def load_capabilities(skill_dir: Path, only_skill: str | None = None):
    """中央库 skill.yaml -> [(skill, cap_dict), ...]（无 capabilities 的技能跳过）。"""
    out = []
    if not skill_dir.exists():
        raise FileNotFoundError("skill library not found: %s" % skill_dir)
    for d in sorted(skill_dir.iterdir()):
        if not d.is_dir():
            continue
        if only_skill and d.name != only_skill:
            continue
        sy = d / "skill.yaml"
        if not sy.exists():
            continue
        try:
            data = json.loads(_yaml_load(sy))
        except Exception as e:
            print("[WARN] %s/skill.yaml parse failed: %s" % (d.name, e))
            continue
        caps = ((data.get("dependencies") or {}).get("code") or {}).get("capabilities") or []
        for c in caps:
            if not c.get("id"):
                continue
            out.append((d.name, c))
    return out


def _yaml_load(path: Path) -> str:
    """轻量 YAML 读取：依赖 pyyaml（mcp-server venv 已有）。"""
    import yaml
    with path.open(encoding="utf-8") as f:
        return json.dumps(yaml.safe_load(f), ensure_ascii=False, default=str)


def main() -> int:
    ap = argparse.ArgumentParser(description="sync skill.yaml capabilities -> Mem0 declarative")
    ap.add_argument("--apply", action="store_true", help="execute writes (default: dry-run)")
    ap.add_argument("--skill", default=None, help="sync only one skill directory")
    ap.add_argument("--data-dir", default=None, help="override Mem0 data dir")
    ap.add_argument("--skill-dir", default=str(config.SKILL_DIR), help="central skill library path")
    args = ap.parse_args()

    store = MemoryStore(data_dir=Path(args.data_dir) if args.data_dir else None)
    try:
        desired = load_capabilities(Path(args.skill_dir), args.skill)
        # 现有 declarative+skill 条目按 (skill, capability_id) 索引
        existing = {}
        for h in store.list(filters={"user_id": schema.SHARED_USER_ID,
                                     "memory_type": "declarative", "source": "skill"},
                            top_k=2000):
            m = h.get("metadata") or {}
            key = (m.get("skill"), m.get("capability_id"))
            if key[0] and key[1]:
                existing[key] = h

        stats = {"added": [], "updated": [], "removed": [], "unchanged": []}
        desired_set = set()
        for skill, cap in desired:
            key = (skill, cap["id"])
            desired_set.add(key)
            item = schema.build_capability_item(skill, cap)
            old = existing.get(key)
            if old is None:
                stats["added"].append((key, item))
            elif (old.get("content") or "") != item["content"]:
                stats["updated"].append((key, old, item))
            else:
                stats["unchanged"].append(key)

        # 孤儿：Mem0 有但中央库已无对应能力
        for key, h in existing.items():
            if key not in desired_set:
                stats["removed"].append((key, h))

        print("== sync %s ==" % ("APPLY" if args.apply else "DRY-RUN"))
        print("  desired(skill.yaml): %d  existing(mem0): %d" % (len(desired), len(existing)))
        print("  added=%d updated=%d removed=%d unchanged=%d" % (
            len(stats["added"]), len(stats["updated"]), len(stats["removed"]), len(stats["unchanged"])))
        for key, item in stats["added"]:
            print("  [ADD]   %s/%s id=%s" % (key[0], key[1], item["id"]))
        for key, old, item in stats["updated"]:
            print("  [UPD]   %s/%s old_id=%s new_id=%s" % (
                key[0], key[1], (old.get("metadata") or {}).get("item_id"), item["id"]))
            print("          old: %s" % (old.get("content") or "")[:80])
            print("          new: %s" % item["content"][:80])
        for key, h in stats["removed"]:
            print("  [DEL]   %s/%s id=%s" % (key[0], key[1], (h.get("metadata") or {}).get("item_id")))

        if not args.apply:
            print("  (dry-run, no writes; re-run with --apply to execute)")
            return 0

        # ---- apply ----
        for key, item in stats["added"]:
            res = store.add(item, infer=False)
            print("  applied ADD  %s/%s -> %s" % (key[0], key[1], res.get("status")))
        for key, old, item in stats["updated"]:
            old_id = (old.get("metadata") or {}).get("item_id")
            if old_id:
                store.delete(old_id)
            res = store.add(item, infer=False)
            print("  applied UPD  %s/%s -> %s" % (key[0], key[1], res.get("status")))
        for key, h in stats["removed"]:
            old_id = (h.get("metadata") or {}).get("item_id")
            if old_id:
                store.delete(old_id)
                print("  applied DEL  %s/%s" % (key[0], key[1]))

        st = store.stats()
        print("== result ==")
        print("  memory total: %d | declarative: %d" % (st["total"], st["by_memory_type"].get("declarative", 0)))
        return 0
    finally:
        store.close()


if __name__ == "__main__":
    sys.exit(main())
