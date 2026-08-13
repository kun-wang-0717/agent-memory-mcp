import json, sys, io
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')
out = {}
try:
    import mem0
    out['mem0_version'] = getattr(mem0, '__version__', 'unknown')
    from mem0 import Memory
    out['Memory_methods'] = [m for m in dir(Memory) if not m.startswith('_')]
    # config structures
    for modpath, label in [
        ('mem0.configs.embeddings.base', 'embedder_config'),
        ('mem0.configs.vector_stores.base', 'vector_config'),
        ('mem0.configs.llms.base', 'llm_config'),
    ]:
        try:
            mod = __import__(modpath, fromlist=['x'])
            base = getattr(mod, 'BaseEmbedderConfig') if 'embeddings' in modpath else (getattr(mod, 'BaseVectorStoreConfig') if 'vector' in modpath else getattr(mod, 'BaseLLMConfig'))
            out[label] = sorted(f for f in dir(base) if not f.startswith('_'))
        except Exception as e:
            out[label] = f'ERR {e}'
    # check provider class names for embeddings/vector stores
    try:
        from mem0.configs.embeddings.base import EmbedderConfig
        out['embedder_provider_names'] = sorted(p for p in dir(EmbedderConfig) if not p.startswith('_'))
    except Exception as e:
        out['embedder_provider_names'] = f'ERR {e}'
    try:
        import mem0.vector_stores as vs
        out['vector_store_providers'] = sorted(x for x in dir(vs) if not x.startswith('_'))
    except Exception as e:
        out['vector_store_providers'] = f'ERR {e}'
    try:
        import mem0.embeddings as em
        out['embedder_providers'] = sorted(x for x in dir(em) if not x.startswith('_'))
    except Exception as e:
        out['embedder_providers'] = f'ERR {e}'
    # add/search signatures
    import inspect
    for name in ['add','search','get_all','update','delete','delete_all','reset']:
        try:
            fn = getattr(Memory, name)
            out[f'sig_{name}'] = str(inspect.signature(fn))
        except Exception as e:
            out[f'sig_{name}'] = f'ERR {e}'
except Exception as e:
    import traceback; out['FATAL'] = traceback.format_exc()
with open('results/probe.json','w',encoding='utf-8') as f:
    json.dump(out, f, ensure_ascii=False, indent=2, default=str)
print(json.dumps(out, ensure_ascii=False, indent=2, default=str)[:6000])
