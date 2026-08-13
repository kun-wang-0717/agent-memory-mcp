# -*- coding: utf-8 -*-
import os, sys, io, json, time
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
os.environ['HTTPS_PROXY']='http://127.0.0.1:7897'; os.environ['HTTP_PROXY']='http://127.0.0.1:7897'
os.environ['MEM0_TELEMETRY']='False'; os.environ['TOKENIZERS_PARALLELISM']='false'
BASE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(BASE,'results')
out = {}
t0=time.time()
try:
    from mem0 import Memory
    cfg = {"llm":{"provider":"openai","config":{"model":"gpt-4o-mini","api_key":"x"}},
           "embedder":{"provider":"huggingface","config":{"model":"BAAI/bge-small-zh-v1.5"}},
           "vector_store":{"provider":"qdrant","config":{"collection_name":"mem0_qd_verify","path":os.path.join(RESULTS,'mem0_qdrant'),"embedding_model_dims":512}},
           "history_db_path": os.path.join(RESULTS,"mem0_history_qd.db")}
    m = Memory.from_config(cfg)
    out['init_ok']=True; out['init_s']=round(time.time()-t0,1)
    m.delete_all(user_id="u-admin", agent_id="agent-v")
    m.add("QD验证：夜盘交易时间是21:00开始", user_id="u-admin", agent_id="agent-v", infer=False)
    r = m.search("夜盘几点", filters={"user_id":"u-admin","agent_id":"agent-v"}, top_k=5)
    out['search_ok']=True
    out['results']=r
except Exception as e:
    import traceback; out['error']=traceback.format_exc()
out['total_s']=round(time.time()-t0,1)
with open(os.path.join(RESULTS,'verify2.json'),'w',encoding='utf-8') as f:
    json.dump(out,f,ensure_ascii=False,indent=2,default=str)
print(json.dumps(out,ensure_ascii=False,indent=2,default=str)[:3000])
