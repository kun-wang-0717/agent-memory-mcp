# -*- coding: utf-8 -*-
"""memory-item v1 schema —— 常量、ID 生成与校验（与 docs/记忆schema-v1.md §2/§3 对齐）。

本模块不依赖 mem0，可被校验脚本 / MCP server / 种子脚本共同引用。
"""
from __future__ import annotations

import hashlib
from typing import Any, Dict, List, Optional

# ---- 枚举（v1 定稿） ----
TYPE_ENUM = {"semantic", "episodic", "declarative", "procedural", "meta"}
MEMORY_TYPE_ENUM = {"semantic", "episodic", "declarative", "procedural_memory", "meta"}
SOURCE_ENUM = {"skill", "dialog", "registry", "review", "system"}
SCOPE_ENUM = {"shared", "self", "cross"}          # cross 远期
APPROVED_ENUM = {"none", "pending", "approved", "rejected"}
AUDIT_ACTIONS = {"add", "approve", "update", "forget", "reject"}
REF_KINDS = {"skill_file", "registry", "script", "url"}

SHARED_USER_ID = "platform-shared"

REQUIRED_FIELDS = ("id", "type", "memory_type", "source", "scope", "agent_id",
                   "user_id", "content", "approved", "retention", "created_at", "audit")


def make_id(content: str, agent_id: Optional[str], memory_type: Optional[str],
            event_date: Optional[str]) -> str:
    """确定性 id：sha256(content+agent_id+memory_type+event_date) 前 16 位。"""
    raw = "%s|%s|%s|%s" % (content or "", agent_id or "", memory_type or "", event_date or "")
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def user_id_for(scope: str, agent_id: Optional[str]) -> str:
    """scope → Mem0 user_id 隔离键（docs/记忆schema-v1.md §4）。"""
    if scope == "shared":
        return SHARED_USER_ID
    if scope == "self":
        return "self:%s" % (agent_id or "unknown")
    if scope == "cross":
        return "cross:%s" % (agent_id or "unknown")
    raise ValueError("unknown scope: %s" % scope)


def validate_item(item: Dict[str, Any]) -> List[str]:
    """校验一个 memory-item v1 草稿，返回错误列表（空 = 合法）。"""
    errs = []
    for f in REQUIRED_FIELDS:
        if item.get(f) is None:
            errs.append("missing:%s" % f)
    if item.get("type") not in TYPE_ENUM:
        errs.append("bad_type:%s" % item.get("type"))
    if item.get("memory_type") not in MEMORY_TYPE_ENUM:
        errs.append("bad_memory_type:%s" % item.get("memory_type"))
    if item.get("source") not in SOURCE_ENUM:
        errs.append("bad_source:%s" % item.get("source"))
    if item.get("scope") not in SCOPE_ENUM:
        errs.append("bad_scope:%s" % item.get("scope"))
    if item.get("approved") not in APPROVED_ENUM:
        errs.append("bad_approved:%s" % item.get("approved"))
    if not item.get("content"):
        errs.append("empty_content")
    ret = item.get("retention")
    if not isinstance(ret, dict) or "ttl_days" not in ret:
        errs.append("bad_retention")
    for a in item.get("audit", []):
        if a.get("action") not in AUDIT_ACTIONS:
            errs.append("bad_audit_action:%s" % a.get("action"))
    return errs


# ---- capability item builder: skill.yaml capabilities[] -> declarative memory-item ----
# Stable reconciliation anchor = (skill, capability_id); make_id unchanged (id depends on content, P1-compatible).
_CAP_PURPOSE_OVERRIDE = {
    # P5 pre-1 Chinese anchor special case: skill.yaml purpose is technical ("调用:...含:..."),
    # keep human-readable Chinese description in retrieval content to avoid pure-vector ambiguity.
    'bollinger_series': '布林带（Bollinger Bands）序列计算：基于收盘价与 N 日均值计算中轨、上轨（upper）与下轨，用于趋势与波动率分析。',
}


def capability_content(signature: str, purpose: str,
                       capability_id: Optional[str] = None) -> str:
    """declarative capability content: "signature — purpose" (Chinese anchor preferred)."""
    p = purpose or ''
    if capability_id and capability_id in _CAP_PURPOSE_OVERRIDE:
        p = _CAP_PURPOSE_OVERRIDE[capability_id]
    if not p:
        return signature or ''
    return '%s — %s' % (signature or '', p)


def build_capability_item(skill: str, cap: Dict[str, Any]) -> Dict[str, Any]:
    """Central-library skill.yaml capabilities[] -> declarative memory-item v1.

    Field mapping (docs/统一管理闭环梳理与增量同步实施方案.md §3.2):
    id->metadata.capability_id; signature/purpose->content+metadata; entry->metadata.entry+refs(script);
    approved->approved=approved + audit(approve). Idempotent: make_id(content, platform, declarative, added).
    """
    import datetime as _dt
    import re as _re
    cap_id = cap.get('id') or ''
    signature = cap.get('signature') or ''
    purpose = cap.get('purpose') or ''
    entry = cap.get('entry') or ''
    approved = cap.get('approved') or {}
    note = str(approved.get('note') or '')
    m = _re.search(r'CCP-\d+-\d+', note)
    proposal_id = m.group(0) if m else ''
    added = str(cap.get('added') or approved.get('at')
                or _dt.date.today().isoformat())[:10]
    content = capability_content(signature, purpose, cap_id)
    item_id = make_id(content, 'platform', 'declarative', added)
    return {
        'id': item_id,
        'type': 'declarative',
        'memory_type': 'declarative',
        'source': 'skill',
        'scope': 'shared',
        'agent_id': 'platform',
        'user_id': SHARED_USER_ID,
        'run_id': None,
        'content': content,
        'refs': [
            {'kind': 'skill_file', 'path': '%s/skill.yaml' % skill, 'commit': None},
            {'kind': 'script', 'path': '%s/%s' % (skill, entry), 'commit': None},
        ],
        'approved': 'approved',
        'proposal_id': proposal_id,
        'retention': {'ttl_days': 0, 'expiration_date': None,
                      'archive_at': None, 'importance': 0.9},
        'event_date': added,
        'created_at': added,
        'updated_at': None,
        'audit': [
            {'at': added, 'action': 'add', 'by': 'platform'},
            {'at': added, 'action': 'approve', 'by': approved.get('by') or 'user'},
        ],
        'metadata': {
            'skill': skill,
            'capability_id': cap_id,
            'signature': signature,
            'purpose': purpose,
            'entry': entry,
        },
    }
