# -*- coding: utf-8 -*-
"""P2 验收：3 个跨会话事实实验全部召回（总纲 §9 P2 / M1）。

每个实验：会话1 add 一条事实 -> 关闭 -> 新会话（新 MemoryStore 实例，同数据目录）
          -> 语义检索 -> 断言命中。
运行：..\..\poc\mem0-poc\.venv\Scripts\python.exe -B -X utf8 tests\test_cross_session_facts.py
"""
import os, sys, json, tempfile, datetime, time, shutil

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("MEM0_TELEMETRY", "False")

from mcp_server.store import MemoryStore
from mcp_server import schema

BASE = os.path.dirname(os.path.abspath(__file__))
TMP = os.path.join(BASE, "tmp")
os.makedirs(TMP, exist_ok=True)

FACTS = [
    ("JWT 签名的密钥不能硬编码在客户端代码中，生产环境必须用环境变量或密钥管理服务存储", "tech"),
    ("PostgreSQL 默认最多允许 100 个连接，高并发场景需要调大 max_connections 并使用连接池", "tech"),
    ("数据库外键约束在有引用记录时禁止直接删除被引用行，必须先删除或更新关联数据", "tech"),
]
QUERIES = [
    ("JWT 密钥怎么存才安全", "JWT"),
    ("Postgres 连接数不够怎么办", "100"),
    ("有外键依赖的表怎么删数据", "外键"),
]

def make_item(text, agent, mem_type, event_date):
    item_id = schema.make_id(text, agent, mem_type, event_date)
    return {
        "id": item_id, "type": mem_type, "memory_type": mem_type, "source": "dialog",
        "scope": "self", "agent_id": agent, "user_id": schema.user_id_for("self", agent),
        "run_id": None, "content": text, "refs": [],
        "approved": "none", "proposal_id": None,
        "retention": {"ttl_days": 0, "expiration_date": None, "archive_at": None, "importance": 0.5},
        "event_date": event_date, "created_at": datetime.datetime.now().isoformat(timespec="seconds"),
        "updated_at": None, "audit": [{"at": datetime.datetime.now().isoformat(timespec="seconds"),
                                       "action": "add", "by": agent}],
        "metadata": {},
    }

def main():
    summary = {"started": datetime.datetime.now().isoformat(), "experiments": {}}
    all_pass = True
    for i, ((fact, cat), (q, needle)) in enumerate(zip(FACTS, QUERIES)):
        agent = "codex" if i == 0 else ("claude" if i == 1 else "opencode")
        data_dir = os.path.join(TMP, "exp%d" % (i + 1))
        shutil.rmtree(data_dir, ignore_errors=True)
        os.makedirs(data_dir, exist_ok=True)
        t0 = time.time()
        # 会话1：写入
        s1 = MemoryStore(data_dir=os.fspath(data_dir))
        item = make_item(fact, agent, "semantic", "2026-08-12")
        r1 = s1.add(item, infer=False)
        s1.close()
        # 新会话：检索
        s2 = MemoryStore(data_dir=os.fspath(data_dir))
        hits = s2.search(q, filters={"scope": "self", "agent_id": agent}, top_k=5)
        s2.close()
        hit = any(needle in (h.get("content") or "") for h in hits)
        top1 = hits[0]["content"][:40] if hits else None
        ok = r1["ok"] and hit
        all_pass = all_pass and ok
        summary["experiments"]["exp%d" % (i + 1)] = {
            "fact": fact[:40], "query": q, "added": r1["status"], "hit": hit,
            "top1": top1, "elapsed_s": round(time.time() - t0, 1),
        }
        print("[exp%d] add=%s search_hit=%s top1=%r" % (i + 1, r1["status"], hit, top1))
    summary["finished"] = datetime.datetime.now().isoformat()
    summary["pass"] = all_pass
    out = os.path.join(TMP, "cross-session-facts.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    print("== %s ==" % ("ALL PASS" if all_pass else "FAIL"))
    print("report:", out)
    return 0 if all_pass else 2

if __name__ == "__main__":
    sys.exit(main())