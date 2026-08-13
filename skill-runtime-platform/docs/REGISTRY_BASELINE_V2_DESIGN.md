# Registry Baseline v2 Schema 设计

> 日期：2026-08-06 | 目标：完整 v1.2 治理字段快照，支持 baseline-guard 字段级识别

## 1. 快照新增字段

### skills[].review

```json
{ "review_status": "reviewed", "reviewer": "registry-review-workflow-v1", "last_reviewed": "2026-08-06" }
```

### skills[].manual_fields

```json
{
  "category": "finance",
  "description": "...",
  "dependencies": { "skills": [], "tools": [], "mcp": [] },
  "invocation": { "mode": "manual", "recommended_invocation": "manual" },
  "context_strategy": "manual_only",
  "agent_compatibility": "codex",
  "tier": "domain",
  "upstream": {}
}
```

## 2. 字段分类（guard v2）

| 分类 | 字段 | 结果 |
|---|---|---|
| AUTO_ALLOWED | manifest.*、quality_gate.*、token_budget.* | WARN（exit 1） |
| REVIEW_REQUIRED | review.*（R11）、lifecycle.status（R13）、manual_fields 变化视为 BLOCK、skill_hash/skill_yaml_hash | WARN（exit 1） |
| BLOCKED | manual_fields（category/dependencies/invocation/context_strategy/agent_compatibility/tier/upstream/description，R12）、skill_id、current_path、skill 删除、schema_version | BLOCK（exit 2） |

## 3. 与 v1 的兼容

- hash 算法与 v1 完全一致（含 __pycache__、文件按字母序、目录按 readdirSync 顺序递归）。
- guard v2 通过 `baseline.skills[0]` 是否含 manifest/review/manual_fields 判断 v1/v2 格式；v1 基线按原字段（manifest_version/quality_gate_status/token_budget/lifecycle_status）兼容比较。
- 同一 registry 的 v1 与 v2 基线可交叉比较（skill_hash/skill_yaml_hash 一致）。
