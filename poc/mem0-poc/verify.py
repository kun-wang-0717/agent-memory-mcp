# -*- coding: utf-8 -*-
import os, sys, io, json
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
os.environ['HTTPS_PROXY']='http://127.0.0.1:7897'; os.environ['HTTP_PROXY']='http://127.0.0.1:7897'
os.environ['TOKENIZERS_PARALLELISM']='false'
BASE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(BASE,'results')
out = {}
from mem0 import Memory
cfg = {"llm":{"provider":"openai","config":{"model":"gpt-4o-mini","api_key":"x"}},
       "embedder":{"provider":"huggingface","config":{"model":"BAAI/bge-small-zh-v1.5"}},
       "vector_store":{"provider":"chroma","config":{"collection_name":"mem0_verify","path":os.path.join(RESULTS,'mem0_data')}},
       "history_db_path": os.path.join(RESULTS,"mem0_history.db")}
m = Memory.from_config(cfg)
m.add("中文验证：止损必须放在关键支撑位下方", user_id="u-admin", agent_id="agent-v", infer=False)
r = m.search("止损怎么设", filters={"user_id":"u-admin","agent_id":"agent-v"}, top_k=3)
out['search'] = r
try:
    m.delete_all()
    out['delete_all_noarg'] = 'OK'
except Exception as e:
    out['delete_all_noarg'] = f'FAIL: {type(e).__name__}: {e}'
try:
    m.delete_all(user_id="u-admin", agent_id="agent-v")
    out['delete_all_witharg'] = 'OK'
except Exception as e:
    out['delete_all_witharg'] = f'FAIL: {type(e).__name__}: {e}'
with open(os.path.join(RESULTS,'verify.json'),'w',encoding='utf-8') as f:
    json.dump(out,f,ensure_ascii=False,indent=2,default=str)
print(json.dumps(out,ensure_ascii=False,indent=2,default=str)[:2500])
