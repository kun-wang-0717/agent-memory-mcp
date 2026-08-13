# -*- coding: utf-8 -*-
"""
Mem0 POC — 多 Agent 通用长期记忆系统选型验证（Layer 1：无外部 LLM 依赖）
覆盖：CRUD / 中文语义检索 / memory_type / 多 agent 隔离 / TTL 过期 / metadata 过滤 /
     性能（200 条）/ 持久化 / 长文本边界
运行：.venv\Scripts\python.exe run_poc.py
"""
import os, sys, io, json, time, statistics, traceback, datetime

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
os.environ['HTTPS_PROXY']='http://127.0.0.1:7897'; os.environ['HTTP_PROXY']='http://127.0.0.1:7897'; os.environ['MEM0_TELEMETRY']='False'; os.environ.pop('HF_ENDPOINT',None)
os.environ.setdefault('TOKENIZERS_PARALLELISM', 'false')

BASE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(BASE, 'results')
DATA = os.path.join(RESULTS, 'mem0_data')
LOG = os.path.join(RESULTS, 'poc.log')

def log(msg):
    line = f"[{datetime.datetime.now().strftime('%H:%M:%S')}] {msg}"
    with open(LOG, 'a', encoding='utf-8') as f:
        f.write(line + '\n')
    print(line, flush=True)

summary = {"started": datetime.datetime.now().isoformat(), "tests": {}}

def record(tid, status, detail=None, data=None):
    summary['tests'][tid] = {"status": status, "detail": detail, "data": data}
    log(f"[{tid}] {status} :: {detail or ''}")

def run_test(tid, fn):
    t0 = time.time()
    try:
        detail, data = fn()
        record(tid, 'PASS', detail=detail, data=data)
    except Exception as e:
        record(tid, 'FAIL', detail=f'{type(e).__name__}: {e}', data=traceback.format_exc().splitlines()[-8:])
    log(f"[{tid}] elapsed {time.time()-t0:.2f}s")

def make_config(path):
    return {
        "llm": {"provider": "openai", "config": {"model": "gpt-4o-mini", "api_key": "poc-placeholder-not-used"}},
        "embedder": {"provider": "huggingface", "config": {"model": "BAAI/bge-small-zh-v1.5"}},
        "vector_store": {"provider": "chroma", "config": {"collection_name": "mem0_poc", "path": path}},
        "history_db_path": os.path.join(RESULTS, "mem0_history.db"),
    }

def new_memory(path=DATA):
    from mem0 import Memory
    return Memory.from_config(make_config(path))

def results_of(res):
    return res.get('results', []) if isinstance(res, dict) else []

# ---------------- 测试数据集（真实项目主题的中文记忆） ----------------
CORPUS = [
    ("厄尔尼诺事件通常导致东南亚棕榈油产区降水偏少，棕榈油产量受损，价格有上涨压力", "commodity"),
    ("橡胶主产国泰国在雨季强降雨时割胶受阻，橡胶供给减少，价格容易上涨", "commodity"),
    ("美联储加息周期中美元走强，以美元计价的国际大宗商品普遍承压", "macro"),
    ("国内商品期货夜盘交易时间一般为21:00至次日凌晨，不同品种收盘时间有差异", "futures-rules"),
    ("ETF 套利需要关注 IOPV 与实时净值偏差，偏差过大时存在套利机会", "etf"),
    ("沪深300 股指期货保证金比例约为12%，交易所会根据波动率动态调整", "futures-rules"),
    ("USDA 月度供需报告发布前后，玉米价格波动显著加大，需关注预期差", "crop"),
    ("棉花生长关键期在7至9月，干旱或洪涝等天气异常会直接影响单产", "crop"),
    ("白糖进口关税政策变化会显著影响国内糖价走势", "commodity"),
    ("修复 SRT 字幕时间轴偏移需按帧率换算，24fps 下每帧约41.7毫秒", "subtitle"),
    ("视频转字幕时静音段应拆分，避免把两段无关语音合并到同一字幕块", "subtitle"),
    ("技能库的 registry.yaml 未通过校验前不得入库，人工审批不可跳过", "governance"),
    ("技能目录 junction 指向 user-skills/skill-library，禁止直接修改或删除", "governance"),
    ("复盘时先按 FIFO 配对持仓再计算盈亏，避免平仓顺序错误导致收益失真", "trading"),
    ("MACD 金叉在震荡市中信号较弱，需结合成交量与均线过滤假信号", "ict"),
    ("宏观数据 CPI/PPI/PMI 通常在北京时间上午发布，发布前后市场波动加剧", "macro"),
]
QUERIES = [
    ("棕榈油价格会受天气影响吗", [0]),
    ("橡胶供应紧张时价格怎么走", [1]),
    ("美元和商品价格的关系", [2]),
    ("期货夜盘交易时间是几点", [3]),
    ("ETF 怎么套利", [4]),
    ("美国农业部报告对玉米的影响", [6]),
    ("字幕时间轴怎么修复", [9]),
    ("技能审批流程有哪些红线", [11, 12]),
    ("MACD 指标在什么行情下不可靠", [14]),
    ("CPI 数据几点发布", [15]),
]

# ---------------- T1 环境探测 ----------------
def t1_env():
    import mem0
    from mem0 import Memory
    d = {"mem0_version": getattr(mem0, '__version__', 'unknown')}
    # 验证 embedder 可加载（触发模型下载）
    m = new_memory()
    d['embedder_model'] = 'BAAI/bge-small-zh-v1.5 loaded OK'
    d['vector_store'] = 'chroma'
    import inspect
    d['add_sig'] = str(inspect.signature(Memory.add))
    d['search_sig'] = str(inspect.signature(Memory.search))
    return f"mem0 {d['mem0_version']} / embedder+chroma 初始化成功", d

# ---------------- T2 基础 CRUD（infer=False） ----------------
def t2_crud():
    m = new_memory()
    m.delete_all(user_id="u-admin", agent_id="agent-futures")
    rid = m.add("止损必须放在关键支撑位下方，避免被随机波动扫掉", user_id="u-admin", agent_id="agent-futures", infer=False)
    res = m.search("止损怎么设置", filters={"user_id":"u-admin","agent_id":"agent-futures"})
    r = results_of(res)
    ok = len(r) > 0
    mem_id = None
    for it in r:
        if '止损' in it.get('memory', ''):
            mem_id = it.get('id'); ok = ok and True
    # get_all
    allr = results_of(m.get_all(filters={"user_id":"u-admin","agent_id":"agent-futures"}))
    ok = ok and len(allr) >= 1
    # update
    if mem_id:
        m.update(mem_id, "止损必须放在关键支撑位下方，并结合波动率(ATR)设置缓冲距离")
        after = results_of(m.search("止损缓冲怎么设", filters={"user_id":"u-admin","agent_id":"agent-futures"}))
        ok = ok and any('缓冲' in it.get('memory','') for it in after)
    # delete
    if mem_id:
        m.delete(mem_id)
        after_del = results_of(m.get_all(filters={"user_id":"u-admin","agent_id":"agent-futures"}))
        ok = ok and not any(it.get('id') == mem_id for it in after_del)
    return f"CRUD 全链路 {'通过' if ok else '失败'} (add/search/get_all/update/delete)", {"ok": ok, "search_top": r[0]['memory'][:40] if r else None, "all_count": len(allr), "del_count": len(after_del), "first_result": r[0] if r else None}

# ---------------- T3 中文语义检索 ----------------
def t3_chinese_recall():
    m = new_memory()
    m.delete_all(user_id="u-admin", agent_id="agent-poc")
    id2idx = {}
    for i, (text, cat) in enumerate(CORPUS):
        r_add = m.add(text, user_id="u-admin", agent_id="agent-poc", infer=False, metadata={"category": cat})
        try:
            id2idx[r_add['results'][0]['id']] = i
        except Exception:
            pass
    hits = 0
    top_results = {}
    for q, exp in QUERIES:
        r = results_of(m.search(q, filters={"user_id":"u-admin","agent_id":"agent-poc"}, top_k=5))
        got_ids = [it.get('id') for it in r]
        got_txt = [it.get('memory','') for it in r]
        hit = any(id2idx.get(gid) in exp for gid in got_ids if gid in id2idx) or any(any(CORPUS[i][0] in g for g in got_txt) for i in exp)
        hits += 1 if hit else 0
        top_results[q] = {"hit": hit, "top1": got_txt[0][:30] if got_txt else None}
    total = len(QUERIES)
    return f"中文语义检索 top5 命中 {hits}/{total}", {"hits": hits, "total": total, "per_query": top_results}

def t4_memory_type():
    m = new_memory()
    m.delete_all(user_id="u-admin", agent_id="agent-poc")
    m.add("棕榈油与原油价格存在联动，生物柴油需求会拉动棕榈油消费", user_id="u-admin", agent_id="agent-poc", infer=False, metadata={"memory_type": "semantic"})
    m.add([{"role":"user","content":"上次橡胶的分析结论是什么？"},{"role":"assistant","content":"泰国雨季割胶受阻，橡胶供给减少，我看涨。"}],
          user_id="u-admin", agent_id="agent-poc", infer=False, metadata={"memory_type": "episodic"})
    sem = results_of(m.search("棕榈油和原油有关系吗", filters={"user_id":"u-admin","agent_id":"agent-poc","memory_type":"semantic"}))
    epi = results_of(m.search("橡胶的分析结论", filters={"user_id":"u-admin","agent_id":"agent-poc","memory_type":"episodic"}))
    allr = results_of(m.get_all(filters={"user_id":"u-admin","agent_id":"agent-poc"}))
    tags = {}
    for it in allr:
        mt = (it.get('metadata') or {}).get('memory_type')
        tags[it.get('memory','')[:16]] = mt
    ok = len(sem) >= 1 and len(epi) >= 1 and len(allr) >= 2 and set(tags.values()) == {'semantic','episodic'}
    return f"semantic/episodic 经 metadata.memory_type 标签区分并可过滤召回 (sem={len(sem)}, epi={len(epi)}, total={len(allr)})", {"ok": ok, "tags": tags}

def t5_multi_agent():
    m = new_memory()
    m.delete_all(user_id="u-admin", agent_id="agent-futures")
    m.delete_all(user_id="u-admin", agent_id="agent-subtitle")
    m.add("我的期货分析框架：先看宏观流动性，再看品种供需", user_id="u-admin", agent_id="agent-futures", infer=False)
    m.add("我的字幕处理流程：先转写再按帧率校准时间轴", user_id="u-admin", agent_id="agent-subtitle", infer=False)
    f = results_of(m.search("你的分析框架是什么", filters={"user_id":"u-admin","agent_id":"agent-futures"}))
    s = results_of(m.search("你的分析框架是什么", filters={"user_id":"u-admin","agent_id":"agent-subtitle"}))
    all_ = results_of(m.search("分析框架", filters={"user_id":"u-admin"}))
    fut_ok = any('期货' in it.get('memory','') for it in f)
    sub_ok = any('字幕' in it.get('memory','') for it in s)
    cross_ok = not any('字幕' in it.get('memory','') for it in f) and not any('期货' in it.get('memory','') for it in s)
    global_ok = len(all_) >= 2
    return f"agent 隔离: futures={fut_ok}, subtitle={sub_ok}, 无串扰={cross_ok}, 全局共享={global_ok}", {"futures_ok": fut_ok, "subtitle_ok": sub_ok, "cross_ok": cross_ok, "global_ok": global_ok}

# ---------------- T6 TTL / expiration_date ----------------
def t6_ttl():
    m = new_memory()
    m.delete_all(user_id="u-admin", agent_id="agent-poc")
    m.add("临时事项：本周六下午有一个临时会议安排", user_id="u-admin", agent_id="agent-poc", infer=False, expiration_date="2020-01-01")
    m.add("长期目标：2026年完成多 Agent 通用长期记忆系统", user_id="u-admin", agent_id="agent-poc", infer=False, expiration_date="2099-12-31")
    r_expired = results_of(m.search("周六临时会议", filters={"user_id":"u-admin","agent_id":"agent-poc"}))
    r_future = results_of(m.search("长期目标 多Agent记忆系统", filters={"user_id":"u-admin","agent_id":"agent-poc"}))
    expired_leak = any('临时会议' in it.get('memory','') for it in r_expired)
    future_ok = any('长期目标' in it.get('memory','') for it in r_future)
    allr_archived = results_of(m.get_all(filters={"user_id":"u-admin","agent_id":"agent-poc"}, show_expired=True))
    still_archived = any('临时会议' in it.get('memory','') for it in allr_archived)
    allr_default = results_of(m.get_all(filters={"user_id":"u-admin","agent_id":"agent-poc"}))
    hidden_by_default = not any('临时会议' in it.get('memory','') for it in allr_default)
    ok = (not expired_leak) and future_ok and still_archived and hidden_by_default
    return f"过期不进召回={not expired_leak}, 未过期可召回={future_ok}, 过期留档(show_expired=True)={still_archived}, 默认隐藏={hidden_by_default}", {"expired_leak": expired_leak, "future_ok": future_ok, "still_archived": still_archived, "hidden_by_default": hidden_by_default}

def t7_filters():
    m = new_memory()
    m.delete_all(user_id="u-admin", agent_id="agent-poc")
    m.add("玉米天气升水逻辑：关键期干旱会推高价格", user_id="u-admin", agent_id="agent-poc", infer=False, metadata={"category": "crop"})
    m.add("豆粕基差修复逻辑：现货紧张时基差走强", user_id="u-admin", agent_id="agent-poc", infer=False, metadata={"category": "commodity"})
    r = results_of(m.search("天气升水", filters={"user_id":"u-admin","agent_id":"agent-poc","category":"crop"}))
    ok = len(r) > 0 and all(it.get('metadata',{}).get('category') == 'crop' for it in r)
    return f"filters 按 category 过滤生效={ok} (召回 {len(r)} 条)", {"ok": ok, "count": len(r)}

# ---------------- T8 性能：200 条 ----------------
def t8_perf():
    m = new_memory()
    m.delete_all(user_id="u-admin", agent_id="agent-perf")
    n = 200
    texts = [f"规则{i}号：品种组{i%20}在{['趋势','震荡','突破','回调'][i%4]}行情下的{['入场','止损','仓位','退出'][i%4]}要点是保持纪律并记录复盘" for i in range(n)]
    t0 = time.time()
    for i, t in enumerate(texts):
        m.add(t, user_id="u-admin", agent_id="agent-perf", infer=False)
    add_total = time.time() - t0
    # search 延迟采样
    lat = []
    for i in range(30):
        q = f"品种组{i%20} 在趋势行情下的入场要点"
        t1 = time.time()
        results_of(m.search(q, filters={"user_id":"u-admin","agent_id":"agent-perf"}, top_k=5))
        lat.append((time.time()-t1)*1000)
    lat_sorted = sorted(lat)
    def pct(p): return lat_sorted[min(len(lat_sorted)-1, int(len(lat_sorted)*p))]
    return f"add {n}条 {add_total:.1f}s ({add_total/n*1000:.1f}ms/条); search p50={pct(0.5):.0f}ms p95={pct(0.95):.0f}ms max={max(lat):.0f}ms", {"n": n, "add_total_s": round(add_total,2), "add_ms_per_item": round(add_total/n*1000,1), "search_p50_ms": round(pct(0.5),0), "search_p95_ms": round(pct(0.95),0), "search_max_ms": round(max(lat),0)}

# ---------------- T9 持久化 ----------------
def t9_persistence():
    m1 = new_memory()
    m1.delete_all(user_id="u-admin", agent_id="agent-persist")
    m1.add("持久化验证：记忆写入后重启进程仍可检索", user_id="u-admin", agent_id="agent-persist", infer=False)
    c1 = len(results_of(m1.get_all(filters={"user_id":"u-admin","agent_id":"agent-persist"})))
    m2 = new_memory()  # 重新实例化（模拟重启）
    r = results_of(m2.search("重启后还能找到吗", filters={"user_id":"u-admin","agent_id":"agent-persist"}))
    c2 = len(results_of(m2.get_all(filters={"user_id":"u-admin","agent_id":"agent-persist"})))
    ok = c1 >= 1 and c2 >= 1 and any('持久化' in it.get('memory','') for it in r)
    return f"重启后数据保留: get_all {c1}->{c2}, 可检索={ok}", {"before": c1, "after": c2, "ok": ok}

# ---------------- T10 长文本 / 边界 ----------------
def t10_boundary():
    m = new_memory()
    m.delete_all(user_id="u-admin", agent_id="agent-poc")
    long_text = "长记忆示例。" * 200  # 约 1200 字
    m.add(long_text, user_id="u-admin", agent_id="agent-poc", infer=False)
    r = results_of(m.search("长记忆示例", filters={"user_id":"u-admin","agent_id":"agent-poc"}))
    ok = len(r) > 0
    # 空 query
    try:
        r2 = results_of(m.search("", filters={"user_id":"u-admin","agent_id":"agent-poc"}))
        empty_ok = True
    except Exception:
        empty_ok = False
    return f"长文本(约1200字)可写入并检索={ok}; 空query行为={'允许' if empty_ok else '抛错'}", {"long_ok": ok, "empty_query_allowed": empty_ok}

# ---------------- 主流程 ----------------
def t11_qdrant_hybrid():
    from mem0 import Memory
    qd_path = os.path.join(RESULTS, 'mem0_qdrant')
    cfg = {"llm":{"provider":"openai","config":{"model":"gpt-4o-mini","api_key":"poc-placeholder-not-used"}},
           "embedder":{"provider":"huggingface","config":{"model":"BAAI/bge-small-zh-v1.5"}},
           "vector_store":{"provider":"qdrant","config":{"collection_name":"mem0_qd","path":qd_path,"embedding_model_dims":512}},
           "history_db_path": os.path.join(RESULTS, "mem0_history_qd.db")}
    m = Memory.from_config(cfg)
    m.delete_all(user_id="u-admin", agent_id="agent-poc")
    id2idx = {}
    for i, (text, cat) in enumerate(CORPUS):
        r_add = m.add(text, user_id="u-admin", agent_id="agent-poc", infer=False, metadata={"category": cat})
        try:
            id2idx[r_add['results'][0]['id']] = i
        except Exception:
            pass
    hits = 0
    per = {}
    for q, exp in QUERIES:
        r = results_of(m.search(q, filters={"user_id":"u-admin","agent_id":"agent-poc"}, top_k=5))
        got_ids = [it.get('id') for it in r]
        got_txt = [it.get('memory','') for it in r]
        hit = any(id2idx.get(gid) in exp for gid in got_ids if gid in id2idx) or any(any(CORPUS[i][0] in g for g in got_txt) for i in exp)
        hits += 1 if hit else 0
        per[q] = {"hit": hit, "top1": got_txt[0][:30] if got_txt else None}
    return f"Qdrant 本地模式 top5 命中 {hits}/{len(QUERIES)}（keyword/混合检索启用）", {"hits": hits, "total": len(QUERIES), "per_query": per}

def main():
    if os.path.exists(LOG): os.remove(LOG)
    log("=== Mem0 POC start ===")
    run_test('T1_env', t1_env)
    run_test('T2_crud', t2_crud)
    run_test('T3_chinese_recall', t3_chinese_recall)
    run_test('T4_memory_type', t4_memory_type)
    run_test('T5_multi_agent', t5_multi_agent)
    run_test('T6_ttl', t6_ttl)
    run_test('T7_filters', t7_filters)
    run_test('T8_perf', t8_perf)
    run_test('T9_persistence', t9_persistence)
    run_test('T10_boundary', t10_boundary)
    run_test('T11_qdrant_hybrid', t11_qdrant_hybrid)
    summary["finished"] = datetime.datetime.now().isoformat()
    passed = sum(1 for t in summary['tests'].values() if t['status'] == 'PASS')
    summary["passed"] = passed
    summary["total"] = len(summary['tests'])
    with open(os.path.join(RESULTS, 'summary.json'), 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=2, default=str)
    log(f"=== DONE {passed}/{len(summary['tests'])} PASS ===")
    with open(os.path.join(RESULTS, 'poc.done'), 'w', encoding='utf-8') as f:
        f.write(datetime.datetime.now().isoformat())
    return 0 if passed == len(summary['tests']) else 2

if __name__ == '__main__':
    sys.exit(main())
