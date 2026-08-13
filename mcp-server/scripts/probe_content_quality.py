# -*- coding: utf-8 -*-
"""probe_content_quality.py - P3 内容质量 A/B 实验。

假设（基于 retrieval_baseline.py FAIL 根因分析）：
- 检索失败条目（A3 全部 4 条 + A1 bollinger 1 条）的 content 以路径/函数签名为主，
  缺少中文语义描述（P1 迁移 content 未包含 metadata.functions[].doc）。
- 若将 content 重建为「路径 + 项目 + 函数签名/中文 doc + 运行方式」，中文查询应恢复命中。

本实验在临时数据目录建两个语料（original / enhanced），跑同一组 5 条失败查询，
验证 enhanced 是否恢复 top1/top5 命中。不触碰 mcp-server/data/ 主数据。
"""
import datetime
import io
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

# 5 条失败查询（与 retrieval_baseline.py 一致）
QUERIES = [
    ("布林带序列计算", "1599eb96fe08967a", "A1"),
    ("ETF 行业轮动事件分析脚本模块", "33c7144bb8ce8f75", "A3"),
    ("ETF 轮动聚类分析脚本", "e76c8b41b0b1d23f", "A3"),
    ("ETF 相关性分析脚本", "0f8cc56600295e2d", "A3"),
    ("ETF 轮动领先滞后分析", "31c3c2717fcb309d", "A3"),
]

# 语料：5 个目标 + 检索时误排前 5 的邻居（保证 A/B 都在同一邻域内）
CORPUS_IDS = [
    "1599eb96fe08967a", "f1f34eb2866c4cf1", "9d8661c2c09e0129", "d7e411508565a109", "08d2f6b4ddf95911",
    "33c7144bb8ce8f75", "e76c8b41b0b1d23f", "0f8cc56600295e2d", "31c3c2717fcb309d",
    "6aa341a761578010", "b2daf2fb8ee0d825", "8efd7a5b35c2ebf4", "c85a4a751691e164",
    "c9276bbac782c0ab", "380dc0c3f11a733c", "eef88b18ca0f58b6", "fa061a6f0bc4b192",
    "8526018f164728c4", "9d144330de76912f",
]

# bollinger 实验性「规范登记描述」（模拟修复：登记时补人工中文描述）
BOLLINGER_DESC = "计算布林带（Bollinger Bands）序列：基于收盘价与 N 日均值计算中轨、上轨（upper）与下轨。"


def load_items():
    cov = json.load(io.open(config.P1_COVERAGE_JSON, encoding="utf-8"))
    by_id = {}
    for key, lst in (cov.get("items") or {}).items():
        for it in lst:
            by_id[it.get("id")] = (key, it)
    return by_id


def build_enhanced(key, it):
    """A3：路径 + 项目 + 函数签名/中文 doc + 运行方式；A1 bollinger：补中文描述。"""
    md = it.get("metadata") or {}
    if key == "A1_capabilities" and it.get("id") == "1599eb96fe08967a":
        return "%s — %s" % (md.get("signature", ""), BOLLINGER_DESC)
    funcs = md.get("functions") or []
    lines = ["%s — %s（%s）:" % (it.get("content", "").split(" — ")[0], md.get("project", ""), md.get("category", ""))]
    for f in funcs:
        doc = (f.get("doc") or "").strip()
        sig = f.get("signature") or (f.get("name", "") + "()")
        if doc:
            lines.append("- %s — %s" % (sig, doc))
        else:
            lines.append("- %s" % sig)
    if md.get("how"):
        lines.append("运行: %s" % md["how"])
    return "\n".join(lines)


def make_item(key, it, mode):
    item = dict(it)
    if mode == "original":
        item["content"] = it.get("content", "")
    else:
        item["content"] = build_enhanced(key, it)
    item["scope"] = "shared"
    item["agent_id"] = "platform"
    item["user_id"] = schema.SHARED_USER_ID
    return item


def run_variant(name, by_id, mode, tmp_dir):
    store = MemoryStore(data_dir=tmp_dir)
    for iid in CORPUS_IDS:
        key, it = by_id[iid]
        store.add(make_item(key, it, mode), infer=False)
    results = []
    for q, exp_id, asset in QUERIES:
        hits = store.search(q, filters={"user_id": schema.SHARED_USER_ID}, top_k=5)
        got = [h.get("item_id") for h in hits]
        results.append({
            "query": q, "asset": asset, "expected_id": exp_id,
            "top1_hit": bool(got) and got[0] == exp_id,
            "top5_hit": exp_id in got,
            "top5_ids": got,
        })
        print("[%s] %s top1=%s top5=%s" % (name, q[:20], results[-1]["top1_hit"], results[-1]["top5_hit"]))
    store.close()
    return results


def main():
    by_id = load_items()
    base = config.REPO_ROOT / "mcp-server" / "tests" / "tmp" / "probe-content"
    out_a = run_variant("original", by_id, "original", base / "a-original")
    out_b = run_variant("enhanced", by_id, "enhanced", base / "b-enhanced")

    # 每目标增强内容 doc 覆盖率
    coverage = {}
    for iid in CORPUS_IDS:
        key, it = by_id[iid]
        funcs = (it.get("metadata") or {}).get("functions") or []
        n_doc = sum(1 for f in funcs if (f.get("doc") or "").strip())
        coverage[iid] = {"key": key, "functions": len(funcs), "with_doc": n_doc,
                         "content_len": len(it.get("content") or ""),
                         "enhanced_len": len(build_enhanced(key, it))}

    report = {
        "generated": datetime.datetime.now().isoformat(timespec="seconds"),
        "corpus_ids": CORPUS_IDS,
        "queries": QUERIES,
        "original": {"top1": sum(1 for r in out_a if r["top1_hit"]), "top5": sum(1 for r in out_a if r["top5_hit"]), "rows": out_a},
        "enhanced": {"top1": sum(1 for r in out_b if r["top1_hit"]), "top5": sum(1 for r in out_b if r["top5_hit"]), "rows": out_b},
        "doc_coverage": coverage,
    }
    out_dir = config.REPO_ROOT / "reports" / "p3-retrieval-baseline"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "content-quality-ab.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("== original top1=%d/%d top5=%d/%d ==" % (report["original"]["top1"], len(QUERIES), report["original"]["top5"], len(QUERIES)))
    print("== enhanced top1=%d/%d top5=%d/%d ==" % (report["enhanced"]["top1"], len(QUERIES), report["enhanced"]["top5"], len(QUERIES)))
    print("report:", out_dir / "content-quality-ab.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())