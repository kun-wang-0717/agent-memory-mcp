# -*- coding: utf-8 -*-
"""Mem0 内嵌封装层（store.py）—— memory-item v1 <-> Mem0 2.0.18。

对齐 docs/记忆schema-v1.md §6 字段映射；封装 Mem0 选型实测事实（docs/Mem0选型实测报告.md F1-F6）：
- search/get_all 必须用 filters={"user_id"/"agent_id"/"run_id", ...}，不能顶层传参（F1）
- metadata 键平铺即可直接作 filter 键（实测：不写 "metadata." 前缀）
- 空 query 前置校验抛错（F4）
- procedural 本体写入 v1 阶段禁用（需 LLM+agent_id，Layer2 待测，F2）
- 单条 delete 仅供本机人工 CLI（memory_admin.py），MCP 工具面不暴露（红线：审批/删除不暴露给 agent）

本模块是 P2 MCP server 与 P2/P3/P4 脚本共用的唯一 Mem0 入口。
"""
from __future__ import annotations

import datetime as _dt
import json
import os
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

# ---- Mem0 运行环境（须在 import mem0 之前设置；模型已入 HF 缓存，仍须防挂载失败）----
os.environ.setdefault("HTTPS_PROXY", "http://127.0.0.1:7897")
os.environ.setdefault("HTTP_PROXY", "http://127.0.0.1:7897")
os.environ["MEM0_TELEMETRY"] = "False"
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

from mem0 import Memory  # noqa: E402

from . import config, schema  # noqa: E402

_LOCK = threading.Lock()


def _scalar(v: Any) -> Any:
    """metadata 值平铺：dict/list -> JSON 字符串；其余保持标量（可作 filter 键）。"""
    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    return json.dumps(v, ensure_ascii=False, default=str)


def _expiration_date(item: Dict[str, Any]) -> Optional[str]:
    """retention -> Mem0 expiration_date（YYYY-MM-DD）。ttl_days>0 时按 created_at 换算。"""
    ret = item.get("retention") or {}
    exp = ret.get("expiration_date")
    if exp:
        return str(exp)[:10]
    ttl = int(ret.get("ttl_days") or 0)
    if ttl <= 0:
        return None
    base = (item.get("created_at") or _dt.date.today().isoformat())[:10]
    try:
        d = _dt.date.fromisoformat(base) + _dt.timedelta(days=ttl)
    except ValueError:
        d = _dt.date.today() + _dt.timedelta(days=ttl)
    return d.isoformat()


def _flatten_metadata(item: Dict[str, Any]) -> Dict[str, Any]:
    """memory-item v1 -> Mem0 metadata（全部平铺键，可直接过滤；refs/audit 存 JSON 串）。"""
    meta: Dict[str, Any] = {}
    for k, v in (item.get("metadata") or {}).items():
        meta[str(k)] = _scalar(v)
    meta["item_id"] = item.get("id")
    meta["item_type"] = item.get("type")
    meta["memory_type"] = item.get("memory_type")
    meta["source"] = item.get("source")
    meta["scope"] = item.get("scope")
    meta["approved"] = item.get("approved")
    if item.get("proposal_id"):
        meta["proposal_id"] = item["proposal_id"]
    if item.get("event_date"):
        meta["event_date"] = item["event_date"]
    meta["created_at"] = item.get("created_at")
    if item.get("updated_at"):
        meta["updated_at"] = item["updated_at"]
    ret = item.get("retention") or {}
    meta["retention_ttl_days"] = int(ret.get("ttl_days") or 0)
    meta["retention_importance"] = float(ret.get("importance") or 0.0)
    if ret.get("archive_at"):
        meta["retention_archive_at"] = ret["archive_at"]
    meta["refs_json"] = json.dumps(item.get("refs") or [], ensure_ascii=False, default=str)
    meta["audit_json"] = json.dumps(item.get("audit") or [], ensure_ascii=False, default=str)
    return meta


def _normalize_hit(hit: Dict[str, Any]) -> Dict[str, Any]:
    """Mem0 结果 -> memory-item 视图（MCP 返回；隐藏 refs_json/audit_json 内部键）。"""
    meta = hit.get("metadata") or {}
    visible = {k: v for k, v in meta.items() if k not in ("refs_json", "audit_json")}
    return {
        "id": hit.get("id"),
        "item_id": meta.get("item_id"),
        "content": hit.get("memory"),
        "memory_type": meta.get("memory_type"),
        "source": meta.get("source"),
        "scope": meta.get("scope"),
        "agent_id": hit.get("agent_id") or meta.get("agent_id"),
        "user_id": hit.get("user_id"),
        "approved": meta.get("approved"),
        "score": round(float(hit.get("score") or 0.0), 4),
        "created_at": hit.get("created_at"),
        "updated_at": hit.get("updated_at"),
        "metadata": visible,
    }


class MemoryStore:
    """Mem0 封装：幂等 add、线程安全索引（item_id <-> mem0 uuid）、字段映射。"""

    def __init__(self, cfg: Optional[dict] = None, data_dir: Optional[Path] = None):
        self.data_dir = Path(data_dir or config.DATA_DIR)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.index_path = self.data_dir / "item-index.json"
        self._index: Dict[str, Dict[str, Any]] = {}
        self._load_index()
        self.memory = Memory.from_config(cfg or config.mem0_config(data_dir=self.data_dir))

    # ---------------- 索引 ----------------
    def _load_index(self) -> None:
        if self.index_path.exists():
            try:
                self._index = json.loads(self.index_path.read_text(encoding="utf-8"))
            except Exception:
                self._index = {}

    def _save_index(self) -> None:
        tmp = self.index_path.with_name(self.index_path.name + ".tmp")
        tmp.write_text(json.dumps(self._index, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(self.index_path)

    def rebuild_index(self) -> Dict[str, Any]:
        """从 Mem0 全量扫描重建 item_id 索引（候选 user_id：shared + 已知 self:*）。"""
        candidates = [schema.SHARED_USER_ID, "self:codex", "self:claude", "self:opencode",
                      "self:unknown"]
        found = 0
        for uid in candidates:
            try:
                res = self.memory.get_all(filters={"user_id": uid}, top_k=100000)
            except Exception:
                continue
            for hit in res.get("results") or []:
                meta = hit.get("metadata") or {}
                iid = meta.get("item_id")
                if not iid:
                    continue
                self._index[iid] = {
                    "memory_id": hit.get("id"), "user_id": uid,
                    "agent_id": hit.get("agent_id") or meta.get("agent_id"), "memory_type": meta.get("memory_type"),
                    "item_type": meta.get("item_type"), "source": meta.get("source"),
                    "scope": meta.get("scope"), "approved": meta.get("approved"),
                    "event_date": meta.get("event_date"), "created_at": meta.get("created_at"),
                    "updated_at": meta.get("updated_at"),
                }
                found += 1
        self._save_index()
        return {"found": found, "indexed": len(self._index)}

    # ---------------- 增 ----------------
    def add(self, item: Dict[str, Any], infer: bool = False,
            force: bool = False) -> Dict[str, Any]:
        errs = schema.validate_item(item)
        if errs:
            raise ValueError("memory-item 校验失败: %s" % "; ".join(errs))
        if item.get("memory_type") == "procedural_memory":
            raise ValueError("procedural 本体写入需 LLM+agent_id（Layer2 待测），v1 仅 declarative 索引条目")
        content = str(item.get("content") or "")
        if not content.strip():
            raise ValueError("content 不能为空")
        item_id = item["id"]
        user_id = item.get("user_id") or schema.user_id_for(
            item.get("scope", "self"), item.get("agent_id"))
        with _LOCK:
            if not force and item_id in self._index:
                return {"ok": True, "status": "exists", "id": item_id,
                        "memory_id": self._index[item_id].get("memory_id"), "user_id": user_id}
            kwargs: Dict[str, Any] = {
                "user_id": user_id, "agent_id": item.get("agent_id"),
                "run_id": item.get("run_id"),
                "infer": infer, "metadata": _flatten_metadata(item),
            }
            exp = _expiration_date(item)
            if exp:
                kwargs["expiration_date"] = exp
            res = self.memory.add(content, **kwargs)  # Mem0 add 首参为 messages（位置传）
            mem0_id = None
            try:
                mem0_id = res["results"][0]["id"]
            except Exception:
                pass
            self._index[item_id] = {
                "memory_id": mem0_id, "user_id": user_id,
                "agent_id": item.get("agent_id"), "memory_type": item.get("memory_type"),
                "item_type": item.get("type"), "source": item.get("source"),
                "scope": item.get("scope"), "approved": item.get("approved"),
                "event_date": item.get("event_date"), "created_at": item.get("created_at"),
                "updated_at": item.get("updated_at"),
            }
            self._save_index()
            return {"ok": True, "status": "updated" if force else "added", "id": item_id,
                    "memory_id": mem0_id, "user_id": user_id}

    # ---------------- 查 ----------------
    def _filters(self, filters: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        f = dict(filters or {})
        if not any(k in f for k in ("user_id", "agent_id", "run_id")):
            scope = f.pop("scope", None)
            agent_id = f.pop("agent_id", None)
            if scope:
                f["user_id"] = schema.user_id_for(scope, agent_id)
            else:
                raise ValueError("filters 必须包含 user_id / agent_id / run_id 之一（F1）")
        return f

    def search(self, query: str, filters: Optional[Dict[str, Any]] = None,
               top_k: int = 5, show_expired: bool = False) -> List[Dict[str, Any]]:
        if not query or not str(query).strip():
            raise ValueError("query 不能为空（R4）")
        f = self._filters(filters)
        res = self.memory.search(query, filters=f, top_k=max(1, int(top_k)),
                                 show_expired=show_expired)
        return [_normalize_hit(h) for h in (res.get("results") or [])]

    def get(self, item_id: str, user_id: Optional[str] = None) -> Optional[Dict[str, Any]]:
        """按 memory-item 确定性 id 取回（幂等键）。"""
        entry = self._index.get(item_id)
        if entry and entry.get("memory_id"):
            try:
                hit = self.memory.get(entry["memory_id"])
                if hit:
                    return _normalize_hit(hit)
            except Exception:
                pass
        candidates: List[str] = []
        if user_id:
            candidates.append(user_id)
        candidates += [ent.get("user_id") for ent in self._index.values() if ent.get("user_id")]
        candidates = list(dict.fromkeys(candidates)) or [schema.SHARED_USER_ID]
        for uid in candidates:
            try:
                res = self.memory.get_all(filters={"user_id": uid, "item_id": item_id})
                hits = res.get("results") or []
                if hits:
                    self._index.setdefault(item_id, {"memory_id": hits[0].get("id"),
                                                     "user_id": uid})
                    self._save_index()
                    return _normalize_hit(hits[0])
            except Exception:
                continue
        return None

    def list(self, filters: Optional[Dict[str, Any]] = None, top_k: int = 200,
             show_expired: bool = False) -> List[Dict[str, Any]]:
        f = self._filters(filters)
        res = self.memory.get_all(filters=f, top_k=max(1, int(top_k)),
                                  show_expired=show_expired)
        return [_normalize_hit(h) for h in (res.get("results") or [])]

    # ---------------- 改 ----------------
    def update(self, item_id: str, text: Optional[str] = None,
               metadata: Optional[Dict[str, Any]] = None,
               expiration_date: Optional[str] = None) -> Dict[str, Any]:
        entry = self._index.get(item_id)
        if not entry or not entry.get("memory_id"):
            raise KeyError("item 不在索引中: %s" % item_id)
        kw: Dict[str, Any] = {}
        if text is not None:
            if not str(text).strip():
                raise ValueError("text 不能为空")
            kw["text"] = text
        if metadata is not None:
            meta = {str(k): _scalar(v) for k, v in metadata.items()}
            meta["item_id"] = item_id
            kw["metadata"] = meta
        if expiration_date is not None:
            kw["expiration_date"] = expiration_date
        if kw:
            self.memory.update(entry["memory_id"], **kw)
        return {"ok": True, "id": item_id, "memory_id": entry["memory_id"]}

    # ---------------- 删（仅本机人工 CLI 调用）----------------
    def delete(self, item_id: str) -> Dict[str, Any]:
        entry = self._index.get(item_id)
        if not entry or not entry.get("memory_id"):
            return {"ok": False, "id": item_id, "detail": "item 不在索引中"}
        self.memory.delete(entry["memory_id"])
        self._index.pop(item_id, None)
        self._save_index()
        return {"ok": True, "id": item_id, "memory_id": entry["memory_id"]}

    # ---------------- 统计 ----------------
    def stats(self) -> Dict[str, Any]:
        st = {"total": 0, "by_memory_type": {}, "by_source": {}, "by_scope": {},
              "by_approved": {}, "by_agent": {}, "by_skill": {}}
        for ent in self._index.values():
            st["total"] += 1
            for key, field in (("by_memory_type", "memory_type"), ("by_source", "source"),
                               ("by_scope", "scope"), ("by_approved", "approved"),
                               ("by_agent", "agent_id")):
                v = ent.get(field) or "unknown"
                st[key][v] = st[key].get(v, 0) + 1
        return st

    # ---------------- 审计（P5 前置-2 governance）----------------
    def _get_raw(self, item_id: str) -> Optional[Dict[str, Any]]:
        entry = self._index.get(item_id)
        if not entry or not entry.get("memory_id"):
            return None
        try:
            return self.memory.get(entry["memory_id"])
        except Exception:
            return None

    def audit(self, item_id: Optional[str] = None,
              agent_id: Optional[str] = None, limit: int = 50) -> List[Dict[str, Any]]:
        """审计日志：读 memory-item 的 audit 字段（写入留痕，100% 可追溯）。"""
        rows: List[Dict[str, Any]] = []
        if item_id:
            raw = self._get_raw(item_id)
            if raw:
                meta = raw.get("metadata") or {}
                try:
                    audits = json.loads(meta.get("audit_json") or "[]")
                except Exception:
                    audits = []
                for a in audits:
                    rows.append({"item_id": item_id, **a})
            return rows
        items = [(iid, ent) for iid, ent in self._index.items()
                 if not agent_id or ent.get("agent_id") == agent_id]
        for iid, ent in items[:max(1, int(limit))]:
            raw = self._get_raw(iid)
            if not raw:
                continue
            meta = raw.get("metadata") or {}
            try:
                audits = json.loads(meta.get("audit_json") or "[]")
            except Exception:
                audits = []
            for a in audits:
                rows.append({"item_id": iid, "memory_type": ent.get("memory_type"),
                             "scope": ent.get("scope"), **a})
        return rows

    # ---------------- 健康巡检（P5 前置-2 governance）----------------
    def health(self) -> Dict[str, Any]:
        """一致性巡检：item-index ↔ Qdrant 集合点数一致；返回健康报告。"""
        index_count = len(self._index)
        vec_count = None
        has_bm25 = False
        try:
            vs = getattr(self.memory, "vector_store", None)
            has_bm25 = bool(getattr(vs, "_has_bm25_slot", False))
            client = getattr(vs, "client", None)
            if client is not None and hasattr(client, "count"):
                vec_count = int(client.count(config.COLLECTION_NAME).count)
        except Exception:
            pass
        return {
            "index_count": index_count,
            "vector_count": vec_count,
            "consistent": (index_count == vec_count) if vec_count is not None else None,
            "has_bm25_slot": has_bm25,
            "stats": self.stats(),
        }

    def close(self) -> None:
        # mem0 2.0.18 close() only closes SQLite; must also release local Qdrant lock
        try:
            self.memory.close()
        except Exception:
            pass
        try:
            vs = getattr(self.memory, "vector_store", None)
            client = getattr(vs, "client", None) if vs is not None else None
            if client is not None and hasattr(client, "close"):
                client.close()
        except Exception:
            pass