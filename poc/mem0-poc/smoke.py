# -*- coding: utf-8 -*-
import os, sys, io, json, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
os.environ['HTTPS_PROXY']='http://127.0.0.1:7897'; os.environ['HTTP_PROXY']='http://127.0.0.1:7897'; os.environ.pop('HF_ENDPOINT',None)
os.environ.setdefault('TOKENIZERS_PARALLELISM','false')
BASE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(BASE,'results')
DATA = os.path.join(RESULTS,'mem0_data')
out = {'ok': False}
t0 = time.time()
try:
    from mem0 import Memory
    out['import_ok'] = True
    cfg = {
        "llm": {"provider":"openai","config":{"model":"gpt-4o-mini","api_key":"placeholder"}},
        "embedder": {"provider":"huggingface","config":{"model":"BAAI/bge-small-zh-v1.5"}},
        "vector_store": {"provider":"chroma","config":{"collection_name":"mem0_smoke","path":DATA}},
        "history_db_path": os.path.join(RESULTS,"mem0_history.db"),
    }
    m = Memory.from_config(cfg)
    out['init_ok'] = True; out['init_s'] = round(time.time()-t0,1)
    m.delete_all(user_id="u1", agent_id="a1")
    r_add = m.add("测试记忆：止损必须放在关键支撑位下方", user_id="u1", agent_id="a1", infer=False)
    out['add_ok'] = True; out['add_result'] = r_add
    r = m.search("止损怎么设置", user_id="u1", agent_id="a1", top_k=5)
    out['search_ok'] = True
    out['search_results'] = r
    out['ok'] = True
except Exception as e:
    import traceback; out['error'] = traceback.format_exc()
out['total_s'] = round(time.time()-t0,1)
with open(os.path.join(RESULTS,'smoke.json'),'w',encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=2, default=str)
print(json.dumps(out, ensure_ascii=False, indent=2, default=str)[:4000])
