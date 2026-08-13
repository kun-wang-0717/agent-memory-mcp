# -*- coding: utf-8 -*-
"""Agent Memory MCP server —— mcp 2.0 MCPServer（P2 memory 命名空间 + P4 capability 基础）。

工具面（冻结，docs/记忆schema-v1.md §8 / 总纲 §3.3）：
  memory_add / memory_search / memory_get / memory_list / memory_update / memory_stats
  capability_search（只读能力视图）/ capability_register（只生成提案，绝不写中央库）/ capability_status

红线执行（总纲 §1.4 / ADR-4 / D1 / D2）：
- MCP 不暴露 memory_delete / approve（审批、删除仅本机人工 CLI：scripts/memory_admin.py）
- shared 命名空间仅治理 agent（默认 platform）可写，其余 agent 对 shared 只读（D1）
- capability_register 只把提案写入 mcp-server/proposals/，不触碰中央库

运行（stdio）：python -m mcp_server.server
"""
from __future__ import annotations

import asyncio
import datetime as _dt
import functools
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional

from mcp.server.mcpserver import MCPServer

from . import config, schema
from .store import MemoryStore

# D1：shared 命名空间可写 agent（治理角色）；可用 MEMORY_MCP_SHARED_WRITERS 覆盖
SHARED_WRITABLE_AGENTS = {a.strip() for a in os.environ.get(
    "MEMORY_MCP_SHARED_WRITERS", "platform").split(",") if a.strip()}

PROPOSALS_DIR = Path(os.environ.get("MEMORY_MCP_PROPOSALS", str(config.PROPOSALS_DIR)))

_store: Optional[MemoryStore] = None


def get_store() -> MemoryStore:
    global _store
    if _store is None:
        _store = MemoryStore()
    return _store


def _now() -> str:
    return _dt.datetime.now().isoformat(timespec="seconds")


def _today() -> str:
    return _dt.date.today().isoformat()


def _ok(data: Dict[str, Any]) -> Dict[str, Any]:
    return {"ok": True, **data}


def _err(msg: str) -> Dict[str, Any]:
    return {"ok": False, "error": str(msg)}


def _guard(fn):
    """工具统一降级：异常转结构化错误返回，不抛给 MCP 客户端（降级可用原则 1.4-5）。"""
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        try:
            return fn(*args, **kwargs)
        except Exception as e:  # noqa: BLE001
            return _err("%s: %s" % (type(e).__name__, e))
    return wrapper


# ---------------------------------------------------------------- memory 工具
def _memory_add(agent_id: str, text: str, memory_type: str = "semantic",
                scope: str = "self", source: str = "dialog", run_id: Optional[str] = None,
                refs: Optional[List[Dict[str, Any]]] = None,
                metadata: Optional[Dict[str, Any]] = None, ttl_days: int = 0,
                importance: float = 0.5, event_date: Optional[str] = None,
                infer: bool = False, force: bool = False) -> Dict[str, Any]:
    if not agent_id or not str(agent_id).strip():
        return _err("agent_id 不能为空")
    if not text or not str(text).strip():
        return _err("text 不能为空")
    if scope not in schema.SCOPE_ENUM:
        return _err("scope 必须为 %s" % sorted(schema.SCOPE_ENUM))
    if memory_type not in schema.MEMORY_TYPE_ENUM:
        return _err("memory_type 必须为 %s" % sorted(schema.MEMORY_TYPE_ENUM))
    if memory_type == "procedural_memory":
        return _err("procedural 本体写入 v1 阶段禁用（需 LLM+agent_id，Layer2 待测）")
    if source not in schema.SOURCE_ENUM:
        return _err("source 必须为 %s" % sorted(schema.SOURCE_ENUM))
    if scope == "shared" and agent_id not in SHARED_WRITABLE_AGENTS:
        return _err("D1: shared 命名空间仅治理 agent 可写（%s），%s 只读" % (
            ",".join(sorted(SHARED_WRITABLE_AGENTS)), agent_id))

    item_id = schema.make_id(text, agent_id, memory_type, event_date)
    item: Dict[str, Any] = {
        "id": item_id,
        "type": memory_type,               # semantic/episodic/declarative/meta 同串
        "memory_type": memory_type,
        "source": source,
        "scope": scope,
        "agent_id": agent_id,
        "user_id": schema.user_id_for(scope, agent_id),
        "run_id": run_id,
        "content": text,
        "refs": refs or [],
        "approved": "none",                # agent 自主写入；治理沉淀才走提案/审批
        "proposal_id": None,
        "retention": {"ttl_days": int(ttl_days or 0), "expiration_date": None,
                      "archive_at": None, "importance": float(importance or 0.0)},
        "event_date": event_date,
        "created_at": _now(),
        "updated_at": None,
        "audit": [{"at": _now(), "action": "add", "by": agent_id}],
        "metadata": dict(metadata or {}),
    }
    store = get_store()
    res = store.add(item, infer=bool(infer), force=bool(force))
    res["item"] = item
    return _ok(res)


def _memory_search(query: str, agent_id: Optional[str] = None,
                   scope: Optional[str] = None, user_id: Optional[str] = None,
                   memory_type: Optional[str] = None, source: Optional[str] = None,
                   approved: Optional[str] = None, skill: Optional[str] = None,
                   extra_filters: Optional[Dict[str, Any]] = None,
                   top_k: int = 5, show_expired: bool = False) -> Dict[str, Any]:
    if not query or not str(query).strip():
        return _err("query 不能为空（R4）")
    filters: Dict[str, Any] = {}
    if user_id:
        filters["user_id"] = user_id
    elif scope:
        filters["scope"] = scope
        if agent_id:
            filters["agent_id"] = agent_id
    elif agent_id:
        filters["agent_id"] = agent_id
    if memory_type:
        filters["memory_type"] = memory_type
    if source:
        filters["source"] = source
    if approved:
        filters["approved"] = approved
    if skill:
        filters["skill"] = skill
    if extra_filters:
        filters.update(extra_filters)
    hits = get_store().search(query, filters=filters or None, top_k=max(1, int(top_k)),
                              show_expired=bool(show_expired))
    return _ok({"count": len(hits), "results": hits})


def _memory_get(item_id: str, user_id: Optional[str] = None) -> Dict[str, Any]:
    if not item_id:
        return _err("item_id 不能为空")
    hit = get_store().get(item_id, user_id=user_id)
    if hit is None:
        return _ok({"found": False, "item": None})
    return _ok({"found": True, "item": hit})


def _memory_list(agent_id: Optional[str] = None, scope: Optional[str] = None,
                 user_id: Optional[str] = None, memory_type: Optional[str] = None,
                 source: Optional[str] = None, approved: Optional[str] = None,
                 top_k: int = 200, show_expired: bool = False) -> Dict[str, Any]:
    filters: Dict[str, Any] = {}
    if user_id:
        filters["user_id"] = user_id
    elif scope:
        filters["scope"] = scope
        if agent_id:
            filters["agent_id"] = agent_id
    elif agent_id:
        filters["agent_id"] = agent_id
    if memory_type:
        filters["memory_type"] = memory_type
    if source:
        filters["source"] = source
    if approved:
        filters["approved"] = approved
    hits = get_store().list(filters=filters or None, top_k=max(1, int(top_k)),
                            show_expired=bool(show_expired))
    return _ok({"count": len(hits), "results": hits})


def _memory_update(item_id: str, text: Optional[str] = None,
                   ttl_days: Optional[int] = None) -> Dict[str, Any]:
    if not item_id:
        return _err("item_id 不能为空")
    if text is None and ttl_days is None:
        return _err("text / ttl_days 至少提供一个")
    kw: Dict[str, Any] = {}
    if text is not None:
        kw["text"] = text
    if ttl_days is not None:
        from .store import _expiration_date as _exp
        existing = get_store().get(item_id)
        if existing is None:
            return _err("item 不存在: %s" % item_id)
        base = (existing.get("metadata") or {}).get("created_at") or _today()
        exp = _dt.date.fromisoformat(base[:10]) + _dt.timedelta(days=int(ttl_days))
        kw["expiration_date"] = exp.isoformat()
    res = get_store().update(item_id, **kw)
    return _ok(res)


def _memory_stats() -> Dict[str, Any]:
    return _ok({"stats": get_store().stats()})


# ---------------------------------------------------------------- capability 工具（P4 基础）
def _next_proposal_id() -> str:
    PROPOSALS_DIR.mkdir(parents=True, exist_ok=True)
    prefix = "CCP-%s-" % _today().replace("-", "")
    n = 0
    for p in PROPOSALS_DIR.glob("%s*.json" % prefix):
        try:
            n = max(n, int(p.stem.rsplit("-", 1)[-1]))
        except ValueError:
            pass
    return "%s%03d" % (prefix, n + 1)


def _capability_search(query: str, skill: Optional[str] = None,
                       top_k: int = 5) -> Dict[str, Any]:
    """只读能力视图：检索已入库的 declarative 能力条目（来源 skill 中央库映射）。"""
    if not query or not str(query).strip():
        return _err("query 不能为空")
    filters: Dict[str, Any] = {"scope": "shared", "memory_type": "declarative"}
    if skill:
        filters["skill"] = skill
    hits = get_store().search(query, filters=filters, top_k=max(1, int(top_k)))
    return _ok({"count": len(hits), "results": hits})


def _capability_register(agent_id: str, capability_id: str, signature: str,
                         purpose: str, skill: Optional[str] = None,
                         entry: Optional[str] = None,
                         refs: Optional[List[Dict[str, Any]]] = None,
                         deps: Optional[List[str]] = None,
                         metadata: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """能力登记：只生成提案 JSON 到 proposals/，绝不写中央库（ADR-4）。"""
    if not agent_id or not capability_id or not signature or not purpose:
        return _err("agent_id / capability_id / signature / purpose 均必填")
    pid = _next_proposal_id()
    PROPOSALS_DIR.mkdir(parents=True, exist_ok=True)
    proposal = {
        "proposal_id": pid,
        "status": "pending",
        "created_at": _now(),
        "agent_id": agent_id,
        "capability": {
            "id": capability_id, "signature": signature, "purpose": purpose,
            "skill": skill, "entry": entry, "refs": refs or [], "deps": deps or [],
            "metadata": dict(metadata or {}),
        },
        "apply_instructions": (
            "本提案仅记录意图，不直接写入中央库。人工审批通过后，"
            "用 skill-creator-validator / scripts/apply_capability_registration.py "
            "将能力写入 skill.yaml code.capabilities 并 git push，再回到本 CLI 标记 applied。"
        ),
        "audit": [{"at": _now(), "action": "register", "by": agent_id}],
    }
    path = PROPOSALS_DIR / ("%s.json" % pid)
    path.write_text(json.dumps(proposal, ensure_ascii=False, indent=2), encoding="utf-8")
    return _ok({"proposal_id": pid, "status": "pending", "path": str(path), "proposal": proposal})


def _capability_status(proposal_id: Optional[str] = None) -> Dict[str, Any]:
    PROPOSALS_DIR.mkdir(parents=True, exist_ok=True)
    if proposal_id:
        p = PROPOSALS_DIR / ("%s.json" % proposal_id)
        if not p.exists():
            return _err("提案不存在: %s" % proposal_id)
        prop = json.loads(p.read_text(encoding="utf-8"))
        return _ok({"proposal_id": proposal_id, "status": prop.get("status"),
                    "proposal": prop})
    props = []
    for p in sorted(PROPOSALS_DIR.glob("CCP-*.json")):
        try:
            prop = json.loads(p.read_text(encoding="utf-8"))
            props.append({"proposal_id": prop.get("proposal_id"), "status": prop.get("status"),
                          "created_at": prop.get("created_at"),
                          "capability_id": (prop.get("capability") or {}).get("id"),
                          "agent_id": prop.get("agent_id")})
        except Exception:
            continue
    return _ok({"count": len(props), "proposals": props})


# ---------------------------------------------------------------- skill 工具（P5 前置-2）
def _skill_list() -> List[str]:
    d = config.SKILL_DIR
    if not d.exists():
        return []
    return sorted(p.name for p in d.iterdir()
                  if p.is_dir() and (p / "SKILL.md").exists())


def _skill_get(name: Optional[str] = None) -> Dict[str, Any]:
    """返回 SKILL.md 摘要（frontmatter description + 正文前 N 字符，token 预算）。"""
    skills = _skill_list()
    if name is None or name in ("", "list"):
        return _ok({"count": len(skills), "skills": skills})
    path = config.SKILL_DIR / name / "SKILL.md"
    if not path.exists():
        return _err("技能不存在: %s（可用 %d 个，如 %s）" % (
            name, len(skills), ", ".join(skills[:5])))
    text = path.read_text(encoding="utf-8")
    desc = ""
    body = text
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            for line in parts[1].splitlines():
                if line.startswith("description:"):
                    desc = line.split(":", 1)[1].strip()
                    break
            body = parts[2].strip()
    budget = 2000
    return _ok({"name": name, "description": desc,
                "summary": body[:budget], "truncated": len(body) > budget,
                "char_count": len(body)})


# ---------------------------------------------------------------- governance 工具（P5 前置-2）
def _memory_audit(item_id: Optional[str] = None, agent_id: Optional[str] = None,
                  limit: int = 50) -> Dict[str, Any]:
    """审计日志：谁、何时、对哪条记忆做了什么（append-only，100% 可追溯）。"""
    rows = get_store().audit(item_id=item_id, agent_id=agent_id, limit=limit)
    return _ok({"count": len(rows), "audit": rows})


def _system_health() -> Dict[str, Any]:
    """一致性/健康巡检：item-index ↔ 向量集合一致、bm25 槽、信噪分布。"""
    return _ok(get_store().health())


# ---------------------------------------------------------------- server 装配
def build_server() -> MCPServer:
    srv = MCPServer(
        name="agent-memory-mcp",
        title="Agent Memory MCP（多 Agent 通用长期记忆）",
        description="统一记忆 + 能力视图 + 治理：memory_add/search/get/list/update/stats + "
                    "capability_search/register/status + skill_get/memory_audit/system_health",
        version="0.3.0",
        instructions=(
            "任何 agent 接入本 MCP 即获得：全部技能/能力（declarative）+ 语义/情景记忆。\n"
            "红线：shared 命名空间仅治理 agent（platform）可写；能力登记只生成提案，"
            "审批与删除不通过 MCP（本机人工 CLI：scripts/memory_admin.py）。"
        ),
    )

    srv.tool(name="memory_add", title="写入一条长期记忆",
             description="写入 semantic/episodic/declarative/meta 记忆；scope=self 自主写，"
                         "scope=shared 仅治理 agent（D1）；同内容幂等（重复写入自动跳过）。")(
        _guard(_memory_add))
    srv.tool(name="memory_search", title="检索长期记忆",
             description="语义检索（中文 embedding 本地）；query 必填非空；"
                         "支持 scope/agent_id/memory_type/source/approved/skill 过滤。")(
        _guard(_memory_search))
    srv.tool(name="memory_get", title="按 id 取一条记忆",
             description="按确定性 item_id 取回单条记忆。")(
        _guard(_memory_get))
    srv.tool(name="memory_list", title="列出记忆",
             description="按过滤条件列出记忆（默认 shared 或指定 user_id/scope/agent_id）。")(
        _guard(_memory_list))
    srv.tool(name="memory_update", title="更新记忆文本/TTL",
             description="更新单条记忆的文本或 TTL（expiration_date）。")(
        _guard(_memory_update))
    srv.tool(name="memory_stats", title="记忆统计",
             description="按 memory_type/source/scope/approved/agent 统计条目数。")(
        _guard(_memory_stats))
    srv.tool(name="capability_search", title="能力视图检索（只读）",
             description="检索已入库的能力（declarative/shared）；可选按 skill 过滤。")(
        _guard(_capability_search))
    srv.tool(name="capability_register", title="能力登记（生成提案）",
             description="登记新能力：只生成 CCP 提案 JSON 到 proposals/，不写中央库；"
                         "人工审批后按 apply_instructions 落库。")(
        _guard(_capability_register))
    srv.tool(name="capability_status", title="能力提案状态",
             description="按 proposal_id 查单个提案，或不带参数列出全部提案。")(
        _guard(_capability_status))
    srv.tool(name="skill_get", title="技能摘要（P5 前置-2）",
             description="按技能名返回 SKILL.md 摘要（frontmatter description + 正文前 2000 字符，"
                         "token 预算）；不带参数列出全部技能名。")(
        _guard(_skill_get))
    srv.tool(name="memory_audit", title="记忆审计日志（P5 前置-2）",
             description="查询记忆写入留痕（谁、何时、对哪条记忆做了什么）；按 item_id 单查，"
                         "或按 agent_id 列出。")(
        _guard(_memory_audit))
    srv.tool(name="system_health", title="系统健康巡检（P5 前置-2）",
             description="一致性巡检：item-index 与向量集合点数一致、bm25 槽、按类型/来源/范围统计。")(
        _guard(_system_health))
    return srv


def main() -> None:
    srv = build_server()
    asyncio.run(srv.run_stdio_async())


if __name__ == "__main__":
    main()