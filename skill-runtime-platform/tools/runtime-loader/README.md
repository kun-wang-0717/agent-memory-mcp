# runtime-loader v1

Agent Runtime Loader：读取 `runtime/runtime-manifest.json`，按 `agent_type` 分组加载 adapter + skill，
输出 `loaded-agent-runtime.json`。

## 用法

```powershell
node tools/runtime-loader/src/index.ts load --manifest runtime/runtime-manifest.json --runtime-dir runtime --output loaded-agent-runtime.json --expect-18
```

## 检查

- skill path 有效（SKILL.md + skill.yaml）
- runtime/adapters/<skill_id>.yaml 存在
- runtime/agents/<agent_type>/<skill_id>.yaml 存在
- 实时 adapter hash 与 manifest 一致
- `--expect-18`：research 9 / utility 6 / media 2 / automation 1 分布核对

## 退出码

0=PASS，1=WARN，2=BLOCK
