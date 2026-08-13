# Adapter Check v1 设计

> 日期：2026-08-06 | 基于 Registry v1.2 + Baseline v2 的 Adapter 治理检查

## 1. 命令

```bash
adapter-check validate --registry registry.yaml --baseline registry-baseline-v2.json [--json] [--report] [--out <dir>]
```

## 2. 检查规则（A1-A7）

| 规则 | 检查 | 判定 |
|---|---|---|
| A1 | manifest.version | 必须 v1；否则 BLOCK |
| A2 | quality_gate.status | 允许 PASS/WARN；FAIL → BLOCK |
| A3 | risk_level | LOW=自动；MEDIUM=warning；HIGH=需人工确认（WARN） |
| A4 | invocation / context_strategy | 输出 adapter_mode（manual/on_demand/always）；manual+非 manual_only 等不一致 → WARN |
| A5 | token_budget.estimated_tokens / context_mode | 缺失/非法 → BLOCK；与 context_strategy 不一致 → WARN |
| A6 | dependencies.skills 引用存在性 + tools/mcp | 引用不存在 → BLOCK；声明记录 |
| A7 | review_status | reviewed=PASS；pending → WARN |

## 3. 输出

每技能 JSON：`{skill_id, adapter_status, risk_level, invocation_mode, context_mode, adapter_mode, dependency_status, review_status, warnings[], recommendations[]}`。

结果等级：PASS（全部满足）/ WARN（需人工关注）/ BLOCK（禁止运行）。退出码 0/1/2。

## 4. 与 Baseline 集成

- 输入 baseline 用于校验 registry 与冻结基线同步（baseline_synced）。
- adapter-check 只读 registry/baseline；不执行部署、不修改任何文件。
