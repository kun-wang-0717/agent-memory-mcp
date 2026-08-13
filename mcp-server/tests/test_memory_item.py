# -*- coding: utf-8 -*-
"""memory-item v1 schema 单元测试（不依赖 Mem0）。运行：python -B -m pytest tests/test_memory_item.py 或直接 python -B tests/test_memory_item.py"""
import os, sys, datetime
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mcp_server import schema

PASS = []

def check(name, cond):
    PASS.append((name, bool(cond)))
    print(("PASS" if cond else "FAIL") + " :: " + name)

def valid_item(**over):
    item = {
        "id": schema.make_id("测试内容", "codex", "semantic", "2026-08-12"),
        "type": "semantic", "memory_type": "semantic", "source": "dialog",
        "scope": "self", "agent_id": "codex", "user_id": "self:codex",
        "content": "测试内容", "approved": "none",
        "retention": {"ttl_days": 0, "expiration_date": None, "archive_at": None, "importance": 0.5},
        "created_at": "2026-08-12T10:00:00", "audit": [{"at": "2026-08-12", "action": "add", "by": "codex"}],
        "metadata": {},
    }
    item.update(over)
    return item

# --- make_id ---
i1 = schema.make_id("事实A", "codex", "semantic", "2026-08-12")
i2 = schema.make_id("事实A", "codex", "semantic", "2026-08-12")
i3 = schema.make_id("事实A", "codex", "semantic", "2026-08-13")
i4 = schema.make_id("事实B", "codex", "semantic", "2026-08-12")
check("make_id 确定性（同输入同 id）", i1 == i2 and len(i1) == 16)
check("make_id 随 event_date 变化", i1 != i3)
check("make_id 随 content 变化", i1 != i4)

# --- user_id_for ---
check("user_id_for shared -> platform-shared", schema.user_id_for("shared", "codex") == "platform-shared")
check("user_id_for self -> self:<agent>", schema.user_id_for("self", "claude") == "self:claude")
check("user_id_for cross -> cross:<agent>", schema.user_id_for("cross", "opencode") == "cross:opencode")
try:
    schema.user_id_for("bad", "x"); ok = False
except ValueError:
    ok = True
check("user_id_for 非法 scope 抛错", ok)

# --- validate_item ---
check("合法 item 无错误", schema.validate_item(valid_item()) == [])
errs = schema.validate_item(valid_item(content=""))
check("空 content 报错", any("empty_content" in e for e in errs))
errs = schema.validate_item(valid_item(memory_type="nope"))
check("非法 memory_type 报错", any("bad_memory_type" in e for e in errs))
errs = schema.validate_item(valid_item(scope="evil"))
check("非法 scope 报错", any("bad_scope" in e for e in errs))
errs = schema.validate_item(valid_item(approved="self-approved"))
check("非法 approved 报错", any("bad_approved" in e for e in errs))
errs = schema.validate_item(valid_item(retention={"ttl_days": 90}))
check("缺 archive_at/importance 仍合法（ttl_days 必填）", errs == [])
errs = schema.validate_item(valid_item(retention={}))
check("retention 空报错", any("bad_retention" in e for e in errs))
missing = {k: v for k, v in valid_item().items() if k != "id"}
errs = schema.validate_item(missing)
check("缺 id 报错", any("missing:id" in e for e in errs))

n_pass = sum(1 for _, c in PASS if c)
print("== %d/%d PASS ==" % (n_pass, len(PASS)))
sys.exit(0 if n_pass == len(PASS) else 2)