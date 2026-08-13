# -*- coding: utf-8 -*-
"""MCP 工具面冒烟测试（mcp 2.0 MCPServer 进程内 call_tool）。

覆盖：memory_add（shared 权限 D1 / self 幂等）/ memory_search / memory_get /
      memory_list / memory_stats / capability_register / capability_status / capability_search
运行：..\..\poc\mem0-poc\.venv\Scripts\python.exe -B -X utf8 tests\test_server_tools.py
"""
import os, sys, json, asyncio, tempfile, shutil, datetime

# 隔离数据与提案目录（须在 import mcp_server.* 之前设置）
_TMP = os.path.join(os.path.dirname(os.path.abspath(__file__)), "tmp", "server-tools")
shutil.rmtree(_TMP, ignore_errors=True)
os.makedirs(_TMP, exist_ok=True)
os.environ["MEMORY_MCP_DATA"] = os.path.join(_TMP, "data")
os.environ["MEMORY_MCP_PROPOSALS"] = os.path.join(_TMP, "proposals")
os.environ["MEM0_TELEMETRY"] = "False"

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from mcp_server.server import build_server

PASS = []

def check(name, cond, detail=""):
    PASS.append((name, bool(cond)))
    print(("PASS" if cond else "FAIL") + " :: " + name + (" | " + str(detail)[:120] if detail else ""))

def call(srv, name, args):
    res = asyncio.run(srv.call_tool(name, args))
    text = res.content[0].text
    return json.loads(text)

def main():
    srv = build_server()
    # 1) D1：非治理 agent 写 shared 被拒
    r = call(srv, "memory_add", {"agent_id": "codex", "text": "shared 测试", "scope": "shared",
                                 "memory_type": "semantic"})
    check("D1 shared 写权限拦截", r.get("ok") is False and "D1" in r.get("error", ""), r.get("error"))
    # 2) 治理 agent（platform）写 shared 成功
    r = call(srv, "memory_add", {"agent_id": "platform", "text": "治理写入的 shared 记忆：JWT 密钥必须用环境变量存储",
                                 "scope": "shared", "memory_type": "semantic", "source": "system"})
    check("platform 写 shared 成功", r.get("ok") is True and r.get("status") == "added", r)
    shared_id = r.get("id")
    # 3) self 幂等
    r1 = call(srv, "memory_add", {"agent_id": "codex", "text": "JWT 签名的密钥不能硬编码在客户端代码中",
                                  "scope": "self", "memory_type": "semantic"})
    r2 = call(srv, "memory_add", {"agent_id": "codex", "text": "JWT 签名的密钥不能硬编码在客户端代码中",
                                  "scope": "self", "memory_type": "semantic"})
    check("self 写入幂等（第二次 exists）", r1.get("ok") and r2.get("status") == "exists", r2)
    self_id = r1.get("id")
    # 4) search 召回
    r = call(srv, "memory_search", {"query": "JWT 密钥怎么存才安全", "scope": "shared"})
    check("shared 检索命中", r.get("ok") and r.get("count", 0) >= 1, r.get("count"))
    r = call(srv, "memory_search", {"query": "JWT 密钥", "agent_id": "codex", "scope": "self"})
    check("self 检索命中", r.get("ok") and r.get("count", 0) >= 1, r.get("count"))
    # 5) 空 query 前置校验
    r = call(srv, "memory_search", {"query": "", "scope": "shared"})
    check("空 query 拒绝", r.get("ok") is False, r.get("error"))
    # 6) get
    r = call(srv, "memory_get", {"item_id": self_id})
    check("memory_get 命中", r.get("ok") and r.get("found") is True and r["item"].get("item_id") == self_id, r.get("found"))
    # 7) list + stats
    r = call(srv, "memory_list", {"scope": "shared"})
    check("memory_list shared", r.get("ok") and r.get("count", 0) >= 1, r.get("count"))
    r = call(srv, "memory_stats", {})
    check("memory_stats", r.get("ok") and r["stats"].get("total", 0) >= 2, r["stats"].get("total"))
    # 8) capability_register -> 提案（不写中央库）
    r = call(srv, "capability_register", {
        "agent_id": "codex", "capability_id": "calc_volatility",
        "signature": "calc_volatility(prices) -> float",
        "purpose": "计算价格序列波动率", "skill": "trading-coach", "entry": "references/vol.py",
    })
    check("capability_register 生成提案", r.get("ok") and r.get("status") == "pending" and r.get("proposal_id", "").startswith("CCP-"), r.get("proposal_id"))
    pid = r.get("proposal_id")
    prop_path = r.get("path")
    check("提案文件落盘", os.path.exists(prop_path))
    # 9) capability_status
    r = call(srv, "capability_status", {"proposal_id": pid})
    check("capability_status 单查", r.get("ok") and r.get("status") == "pending")
    r = call(srv, "capability_status", {})
    check("capability_status 列表", r.get("ok") and r.get("count", 0) >= 1, r.get("count"))
    # 10) capability_search（空库可正常返回 0）
    r = call(srv, "capability_search", {"query": "波动率"})
    check("capability_search 只读", r.get("ok") and isinstance(r.get("count"), int), r.get("count"))
    # 11) skill_get（P5 前置-2）
    r = call(srv, "skill_get", {"name": "etf-trading-analyst"})
    check("skill_get 单查", r.get("ok") and r.get("name") == "etf-trading-analyst"
          and len(r.get("description", "")) > 0, r.get("name"))
    r = call(srv, "skill_get", {})
    check("skill_get 列表", r.get("ok") and r.get("count", 0) >= 20, r.get("count"))
    # 12) memory_audit（P5 前置-2）
    r = call(srv, "memory_audit", {"item_id": self_id})
    check("memory_audit 单查", r.get("ok") and r.get("count", 0) >= 1, r.get("count"))
    # 13) system_health（P5 前置-2）
    r = call(srv, "system_health", {})
    check("system_health", r.get("ok") and r.get("index_count", 0) >= 1, r.get("index_count"))

    n_pass = sum(1 for _, c in PASS if c)
    print("== %d/%d PASS ==" % (n_pass, len(PASS)))
    return 0 if n_pass == len(PASS) else 2

if __name__ == "__main__":
    sys.exit(main())