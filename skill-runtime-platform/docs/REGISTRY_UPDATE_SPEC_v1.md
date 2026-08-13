# Registry Update Spec v1（skill-check JSON → Registry v1.2）

> 版本：v1.0 | 日期：2026-08-06 | 性质：设计规范（定义转换，不执行）

## 1. 目标

定义 skill-check CLI v1.1 的 JSON 输出如何转换为 Registry v1.2 治理字段，供未来 registry updater 消费。

## 2. 输入

skill-check CLI v1.1 `--json` 输出：

```json
{
  "skill_id": "futures-market-analysis",
  "path": "...",
  "checked_at": "2026-08-06T07:11:18Z",
  "tool_version": "1.1.0",
  "result": "WARN",
  "risk_level": "MEDIUM",
  "checks": {
    "C1": { "status": "PASS", "details": "...", "issues": [], "warnings": [] },
    "C5": { "status": "WARN", "details": "...", "issues": ["large token budget"], "warnings": [{ "check": "C5", "warning_type": "token", "message": "...", "reason": "...", "impact": "...", "mitigation": "..." }] }
  },
  "token_budget": {
    "estimation_method": "cjk-weighted",
    "estimated_tokens": 18292,
    "context_cost": "large",
    "sk_md_bytes": 0,
    "sk_md_kb": 6.2,
    "context_strategy": "manual_only",
    "default_context_cost": 0
  },
  "warnings": [ { "check": "C5", "warning_type": "token", "message": "...", "reason": "...", "impact": "...", "mitigation": "..." } ],
  "recommendations": [ { "priority": "P0", "action": "..." } ]
}
```

## 3. 字段映射表

| skill-check JSON | Registry v1.2 | 转换规则 |
|---|---|---|
| `result` | `quality_gate.status` | 直接映射（PASS/WARN/FAIL） |
| `risk_level` | `quality_gate.risk_level` | 直接映射（LOW/MEDIUM/HIGH） |
| `checked_at` | `quality_gate.checked_at` | 直接映射 |
| `tool_version` | `quality_gate.checked_by` | 前缀 `skill-check-cli-`（如 `skill-check-cli-v1.1.0`） |
| `checks.C1.status` … `checks.C6.status` | `quality_gate.checks.C1.status` … | 只取 status，丢弃 details/issues |
| `warnings[]` | `quality_gate.warnings[]` | 只保留 4 字段：`type←warning_type`、`message`、`impact`、`mitigation`；丢弃 `check`/`reason` |
| `recommendations[]` | `quality_gate.recommendations[]` | 直接映射（priority/action） |
| `token_budget.estimated_tokens` | `token_budget.estimated_tokens` | 直接映射（skill-check 权威） |
| `token_budget.estimation_method` | `token_budget.estimation_method` | 直接映射 |
| `token_budget.default_context_cost` | `token_budget.default_context_cost` | 直接映射 |
| `token_budget.context_strategy` | `token_budget.context_mode` | 字段改名（值不变） |
| `token_budget.context_cost` / `sk_md_*` | （不存储） | 可派生，Registry 不保存（去重原则） |

## 4. 派生/联动规则

1. `manifest.status`：当 `quality_gate.status ∈ {PASS, WARN}` 时自动置为 `validated`；`draft`/`migrated` 由人工维护。
2. `review.review_status`：quality_gate 结果被人工确认后置为 `reviewed`（人工动作，不自动）。
3. `lifecycle.status`：不受 skill-check 影响；仅在人工状态机转换时更新。

## 5. 更新动作分类

| 动作 | 字段 | 触发 |
|---|---|---|
| 自动写入 | quality_gate.*、token_budget.*、manifest.status(validated) | registry updater 运行 skill-check 后 |
| 跳过（人工） | category、dependencies、invocation、agent_compatibility、tier、upstream、duplicates、refactor_plan、lifecycle、review | updater 不触碰 |

## 6. 冲突处理

| 冲突 | 处理 |
|---|---|
| skill.yaml `estimated_tokens` vs skill-check `token_budget` | 写入 skill-check 值；C5 漂移 WARN 保留在 warnings |
| skill.yaml `dependencies` vs adapter-check | registry 以 adapter-check 结论为准（未来实现） |
| 自动字段与人工修改冲突 | 自动字段每次运行覆盖；人工字段保持 |

## 7. 示例转换（futures-market-analysis）

输入：`skill-check <path> --token-mode cjk-weighted --json`

输出写入 registry（仅治理字段）：

```yaml
manifest:
  status: validated
  version: v1
quality_gate:
  status: WARN
  risk_level: MEDIUM
  checked_by: skill-check-cli-v1.1.0
  checked_at: "2026-08-06T07:11:18Z"
  checks:
    C1: {status: PASS}
    C2: {status: PASS}
    C3: {status: PASS}
    C4: {status: PASS}
    C5: {status: WARN}
    C6: {status: PASS}
  warnings:
    - type: token
      message: Skill total token large
      impact: 默认加载占用上下文窗口
      mitigation: manual_only 禁止默认加载；拆分 references；default_context_cost=0
  recommendations:
    - priority: P0
      action: large token（≈18,292），拆分 references 并保持 manual_only
token_budget:
  estimated_tokens: 18292
  estimation_method: cjk-weighted
  default_context_cost: 0
  context_mode: manual_only
```

## 8. 幂等与校验

- updater 应幂等：重复运行只覆盖自动字段，不产生重复 warnings。
- 写入前按 `registry-schema-v1.2.yaml` 校验枚举与结构；非法输入拒绝写入并记录。
