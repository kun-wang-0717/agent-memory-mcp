# -*- coding: utf-8 -*-
"""seed_memory.py — 将 P1 迁移校验报告（coverage.json）的 211 条已映射资产写入 Mem0（P2 数据落地）。

- 全部 scope=shared / user_id=platform-shared / agent_id=platform，infer=False 原文直存（不派生）。
- 幂等：seed-state.json 记录已写入 item_id；store.add 亦按 item-index 幂等（重复写入自动 exists 跳过）。
- 不触碰中央库 / registry / baseline：仅写本地 Mem0 数据目录（mcp-server/data/，gitignore）。
- 运行：..\..\poc\mem0-poc\.venv\Scripts\python.exe -B -X utf8 scripts\seed_memory.py
"""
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

# 资产 -> 内存类型（与 coverage-summary.md 对齐；A2 为派生索引，不单独映射）
ASSET_ORDER = [
    "A1_capabilities", "A3_registries", "A4_cleanups",
    "A5_approval_log", "A6_lessons_log", "A8_insight_dimensions",
]


def normalize(item):
    """强制 shared 命名空间 + platform 治理 agent（原文直存，infer=False）。"""
    it = dict(item)
    it["scope"] = "shared"
    it["agent_id"] = "platform"
    it["user_id"] = schema.SHARED_USER_ID
    return it


# P5 前置-1：bollinger 缺中文语义锚点的登记目的，补人工可读描述
_BOLLINGER_DESC = (
    "布林带（Bollinger Bands）序列计算：基于收盘价与 N 日均值计算中轨、上轨（upper）与下轨，"
    "用于趋势与波动率分析。"
)


# P5 前置-1：文件名 snake_case 关键词 -> 中文，生成模块级中文锚点（解决 A3 代码登记
# content 无中文语义、纯向量无法区分同项目多脚本的问题，配合 BM25 混合检索命中路径型查询）。
_FN_CN = {
    "event": "事件", "cluster": "聚类", "clustering": "聚类", "correlation": "相关性",
    "corr": "相关", "lead": "领先", "lag": "滞后", "pca": "主成分", "fetch": "获取",
    "data": "数据", "backtest": "回测", "baseline": "基线", "rotation": "轮动",
    "cycle": "周期", "regime": "状态", "transition": "转换", "compare": "对比",
    "analysis": "分析", "spread": "价差", "top3": "前三", "lifecycle": "生命周期",
    "return": "收益", "attribution": "归因", "exit": "退出", "adapter": "适配",
    "trade": "交易", "order": "订单", "position": "持仓", "report": "报告",
    "reporting": "报告", "performance": "绩效", "returns": "收益率", "validation": "校验",
    "main": "主程序", "preliminary": "初步", "index": "指数", "close": "平仓",
    "open": "开仓", "buffer": "缓冲", "resume": "恢复", "entry": "入场",
    "failure": "失败", "error": "错误", "code": "代码", "executor": "执行器",
    "client": "客户端", "server": "服务", "chat": "聊天", "collect": "收集",
    "records": "记录", "watch": "监控", "watcher": "监控", "bridge": "桥接",
    "ui": "界面", "runner": "运行器", "stage": "阶段", "enhance": "增强",
    "robust": "稳健", "plan": "计划", "ai": "AI", "system": "系统", "add": "添加",
    "query": "查询", "test": "测试", "all": "全部", "paper": "纸", "night": "夜盘",
    "offset": "偏移", "time": "时间", "fix": "修复",
}


def _cn_module_name(fname: str) -> str:
    """snake_case 文件名 -> 中文模块名（保序去重，最多 6 词）。"""
    stem = fname.rsplit(".", 1)[0].lower()
    words = [w for w in stem.split("_") if w]
    seen = []
    for w in words:
        c = _FN_CN.get(w)
        if c and c not in seen:
            seen.append(c)
    return "".join(seen[:6])


def rebuild_content(it):
    """P5 前置-1：重建 content——中文语义摘要前置、函数明细后置。

    修复 P3 基线两类失败根因（docs/P3-数据试点与中文检索基线.md §4）：
    - A3 代码登记：content 原为「路径 + 函数名拼接」，缺中文 docstring；且函数明细超
      512 token 时把关键中文锚点挤到尾部被截断。重建为「项目/脚本名 + 中文 doc 前置 +
      函数名列表后置」。
    - A1 bollinger：purpose 为代码分析产物（"调用:range,len,sum 含:upper"），无中文锚点。
    幂等性说明：保留原始 item_id（逻辑标识不变），仅改 content（检索用文本）；重种子需
    先清空 data/qdrant 与 item-index.json（重建集合带 bm25 槽）。
    """
    md = it.get("metadata") or {}

    # A1 bollinger 特判：补中文描述
    if it.get("id") == "1599eb96fe08967a":
        out = dict(it)
        sig = md.get("signature") or "bollinger_series(closes, n, k)"
        out["content"] = "%s — %s" % (sig, _BOLLINGER_DESC)
        return out

    funcs = md.get("functions")
    if not funcs:
        return it

    # A3 代码登记：中文 doc 前置，函数名后置
    project = md.get("project") or ""
    category = md.get("category") or ""
    refs = it.get("refs") or []
    script_path = next((r.get("path", "") for r in refs if r.get("kind") == "script"), "")
    fname = script_path.replace("\\", "/").split("/")[-1] if script_path else ""

    with_doc = [f for f in funcs if (f.get("doc") or "").strip()]
    without_doc = [f for f in funcs if not (f.get("doc") or "").strip()]

    # 中文摘要（doc）前置，累计 ≤ 320 字符（前 ~160 token，留 512 token 余量给函数名）
    docs = []
    total = 0
    for f in with_doc:
        d = f["doc"].strip()
        if total + len(d) > 320:
            break
        docs.append(d)
        total += len(d) + 1

    header = "%s/%s（%s）" % (project, fname, category) if fname else "%s（%s）" % (project, category)
    cn = _cn_module_name(fname)
    if cn:
        header = "%s模块 %s" % (cn, header)
    parts = [header]
    if docs:
        parts.append("；".join(docs))
    names = "、".join(f["name"] for f in (with_doc + without_doc))
    if len(names) > 160:
        names = names[:160] + "…"
    if names:
        parts.append("函数：" + names)
    out = dict(it)
    out["content"] = "。".join(p for p in parts if p)
    return out


def main():
    if not config.P1_COVERAGE_JSON.exists():
        print("MISSING coverage.json: %s" % config.P1_COVERAGE_JSON)
        return 1
    data = json.loads(config.P1_COVERAGE_JSON.read_text(encoding="utf-8"))
    items = data.get("items") or {}

    store = MemoryStore(data_dir=config.DATA_DIR)
    state_path = config.SEED_STATE
    state = {"source": str(config.P1_COVERAGE_JSON), "seeded": [], "skipped": [], "errors": []}
    if state_path.exists():
        try:
            state = json.loads(state_path.read_text(encoding="utf-8"))
        except Exception:
            state = {"source": str(config.P1_COVERAGE_JSON), "seeded": [], "skipped": [], "errors": []}
    seeded_set = set(state.get("seeded") or [])

    total = 0
    for key in ASSET_ORDER:
        for raw in items.get(key) or []:
            total += 1
            it = rebuild_content(normalize(raw))
            item_id = it.get("id")
            if item_id in seeded_set:
                state["skipped"].append(item_id)
                continue
            try:
                res = store.add(it, infer=False)
                status = res.get("status")
                if status == "exists":
                    state["skipped"].append(item_id)
                else:
                    state["seeded"].append(item_id)
                print("[seed] %-22s %s %s" % (key, item_id, status))
            except Exception as e:  # noqa: BLE001
                state["errors"].append({"item_id": item_id, "asset": key, "error": str(e)})
                print("[ERR ] %-22s %s %s" % (key, item_id, e))

    state["seeded"] = sorted(set(state["seeded"]))
    state["skipped"] = sorted(set(state["skipped"]))
    state["updated_at"] = datetime.datetime.now().isoformat(timespec="seconds")
    state["counts"] = {
        "total": total, "seeded": len(state["seeded"]),
        "skipped": len(state["skipped"]), "errors": len(state["errors"]),
    }
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")

    # ---------------- 验证 ----------------
    print("== verify ==")
    stats = store.stats()
    print("memory_stats:", json.dumps(stats, ensure_ascii=False))
    probes = [
        ("异常", None),
        ("回撤", None),
        ("止损", None),
        ("calculate", "declarative"),
    ]
    for q, mt in probes:
        try:
            f = {"user_id": schema.SHARED_USER_ID}
            if mt:
                f["memory_type"] = mt
            hits = store.search(q, filters=f, top_k=3)
            top1 = (hits[0].get("content") or "")[:60] if hits else None
            print("search[%s/%s] hits=%d top1=%s" % (q, mt or "-", len(hits), top1))
        except Exception as e:  # noqa: BLE001
            print("search[%s] ERR %s" % (q, e))

    store.close()
    ok = len(state["errors"]) == 0
    print("== %s ==" % ("ALL SEEDED" if ok else "WITH ERRORS"))
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
