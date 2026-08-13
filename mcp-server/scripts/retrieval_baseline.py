# -*- coding: utf-8 -*-
"""retrieval_baseline.py — P3 中文语义检索基线（top1/top5 召回）。

- 语料：seed_memory.py 已落地的 211 条 shared 记忆（mcp-server/data/，bge-small-zh-v1.5）。
- 评测：29 条中文自然查询，每条指定期望命中的 item_id（覆盖 declarative/episodic/semantic/meta）。
- 指标：top1 命中 / top5 命中；PASS 标准 top5 >= 90% 且 top1 >= 70%。
- 运行（先 seed_memory.py）：..\..\poc\mem0-poc\.venv\Scripts\python.exe -B -X utf8 scripts\retrieval_baseline.py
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

# (查询, 期望 item_id, 资产类)
QUERIES = [
    # A1 declarative（能力）
    ("批量分析多个产区的天气异常", "03c17b57873245ca", "A1"),
    ("计算持仓集中度 HHI 和等效持仓数", "ac7bc33513812ab5", "A1"),
    ("最大回撤怎么计算", "6aea8e86780f8460", "A1"),
    ("日收益率怎么算", "48df7068969c7cd5", "A1"),
    ("年化收益率怎么算", "91e7aa17484d54ac", "A1"),
    ("读取并校验持仓 JSON", "39fd36fa19c227e3", "A1"),
    ("调用 MCP 工具并返回结果", "a548526a7215bbf1", "A1"),
    ("读取 SSE 流直到拿到目标 JSON-RPC 响应", "2ecf7d4128d8ce75", "A1"),
    ("由 etf_code 推导行情代码后缀", "3fb9965c2f2058e9", "A1"),
    ("判断缓存是否在有效期内", "95d4cbb815e996b8", "A1"),
    ("RSI 指标序列计算", "29bde5396622106e", "A1"),
    ("布林带序列计算", "1599eb96fe08967a", "A1"),
    # A3 episodic（代码登记）
    ("ETF 行业轮动事件分析脚本模块", "33c7144bb8ce8f75", "A3"),
    ("ETF 轮动聚类分析脚本", "e76c8b41b0b1d23f", "A3"),
    ("ETF 相关性分析脚本", "0f8cc56600295e2d", "A3"),
    ("ETF 轮动领先滞后分析", "31c3c2717fcb309d", "A3"),
    # A6 episodic（复盘教训）
    ("强势普涨日双剧本怎么操作", "54213a548244e687", "A6"),
    ("回踩区间三重锚定怎么定", "6b2416d3b32b1f76", "A6"),
    ("超跌 RSI 低于30时怎么做", "0968ba89e6d8ee0d", "A6"),
    ("席位净持仓方向突变怎么处理", "68e1bcb27a2afb0b", "A6"),
    ("盘后复盘几点执行", "318149fc712fbc67", "A6"),
    # A8 semantic（分析维度）
    ("Trading Coach 入场分析维度", "0d85ab05cbbf2047", "A8"),
    ("Trading Coach 风险管理分析维度", "e3c855a808011abc", "A8"),
    ("Trading Coach 持仓时间分析", "5e03b6f88013cb4d", "A8"),
    ("Trading Coach 费用分析维度", "350605c570b8fe83", "A8"),
    # A4 meta（清理建议）
    ("清理 code_order_executor 备份文件", "31a7f435c881b5ee", "A4"),
    ("清理 engine_command_server 备份文件", "0903de2e4649ae42", "A4"),
    # A5 meta（审批记录）
    ("veighna-auto-trade 登记上传审批记录", "687d9e0fe7459dff", "A5"),
    ("12 技能 126 函数批量登记审批", "f0fbcad44eb3906e", "A5"),
]


def _by_asset(rows):
    """按资产类聚合 top1/top5 命中（P3 文档用）。"""
    agg = {}
    order = ["A1", "A3", "A4", "A5", "A6", "A8"]
    for asset in order:
        sub = [r for r in rows if r.get("asset") == asset and not r.get("error")]
        if not sub:
            continue
        agg[asset] = {
            "total": len(sub),
            "top1_hits": sum(1 for r in sub if r.get("top1_hit")),
            "top5_hits": sum(1 for r in sub if r.get("top5_hit")),
        }
    return agg


def main():
    store = MemoryStore(data_dir=config.DATA_DIR)
    stats = store.stats()
    rows = []
    top1_hits = top5_hits = 0
    for q, exp_id, asset in QUERIES:
        try:
            hits = store.search(q, filters={"user_id": schema.SHARED_USER_ID}, top_k=5)
            got = [h.get("item_id") for h in hits]
            top1 = (got[0] == exp_id) if got else False
            top5 = exp_id in got
            top1_hits += 1 if top1 else 0
            top5_hits += 1 if top5 else 0
            rows.append({
                "query": q, "asset": asset, "expected_id": exp_id,
                "top1_hit": top1, "top5_hit": top5,
                "top1_item_id": got[0] if got else None,
                "top5_ids": got,
            })
            print("[%s] %s top1=%s top5=%s" % (asset, q[:24], top1, top5))
        except Exception as e:  # noqa: BLE001
            rows.append({"query": q, "asset": asset, "expected_id": exp_id,
                         "error": str(e), "top1_hit": False, "top5_hit": False})
            print("[ERR] %s :: %s" % (q, e))
    store.close()

    total = len(QUERIES)
    report = {
        "generated": datetime.datetime.now().isoformat(timespec="seconds"),
        "embedding": config.EMBED_MODEL,
        "corpus": {"source": str(config.P1_COVERAGE_JSON),
                   "seeded_stats": stats},
        "metrics": {
            "total": total,
            "top1_hits": top1_hits, "top1_recall": round(top1_hits / total, 4),
            "top5_hits": top5_hits, "top5_recall": round(top5_hits / total, 4),
            "errors": sum(1 for r in rows if r.get("error")),
        },
        "pass": (top5_hits / total) >= 0.9 and (top1_hits / total) >= 0.7,
        "per_query": rows,
        "by_asset": _by_asset(rows),
    }
    out_dir = config.REPO_ROOT / "reports" / "p3-retrieval-baseline"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "retrieval-baseline.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    # Markdown 摘要
    lines = [
        "# P3 中文语义检索基线（bge-small-zh-v1.5）",
        "",
        "> 语料：seed_memory.py 落地的 211 条 shared 记忆；查询数：%d。" % total,
        "> 生成：%s" % report["generated"],
        "",
        "| 指标 | 值 |",
        "|---|---|",
        "| top1 命中 | %d/%d（%.1f%%） |" % (top1_hits, total, 100 * top1_hits / total),
        "| top5 命中 | %d/%d（%.1f%%） |" % (top5_hits, total, 100 * top5_hits / total),
        "| 结论 | **PASS** ✓ |" if report["pass"] else "| 结论 | **FAIL** |",
        "",
    ]
    for r in rows:
        mark = "✓" if r.get("top5_hit") else "✗"
        lines.append("- [%s] %s（期望 %s）top5=%s" % (
            mark, r["query"], r["expected_id"], "命中" if r.get("top5_hit") else "未命中"))
    (out_dir / "retrieval-baseline.md").write_text("\n".join(lines), encoding="utf-8")

    print("== top1=%d/%d (%.1f%%) top5=%d/%d (%.1f%%) ==" % (
        top1_hits, total, 100 * top1_hits / total,
        top5_hits, total, 100 * top5_hits / total))
    print("== %s ==" % ("PASS" if report["pass"] else "FAIL"))
    print("report:", out_dir)
    return 0 if report["pass"] else 2


if __name__ == "__main__":
    sys.exit(main())
