# registry-validator v1

Registry v1.2 Schema Validator（只读验证门禁）：在 registry.yaml 进入任何 apply / sync / adapter 处理流程之前，验证其是否符合 Registry Schema v1.2。**只验证，不修改。**

## 安装

```bash
cd ~/Projects/user-skills/tools/registry-validator
npm install
```

## 使用

```bash
registry-validator check \
  --registry ~/Projects/user-skills/registry.yaml \
  --schema ~/Projects/user-skills/registry-schema-v1.2.yaml \
  [--expected-skills 18] \
  [--json]
```

`--schema` 默认使用工具内捆绑副本（`schemas/registry-schema-v1.2.yaml`）；`--expected-skills` 缺省不校验数量。

## 检查规则（R1–R8）

| 规则 | 检查 | 结果 |
|---|---|---|
| R1 Schema 基础 | YAML 可解析、根结构正确、user_skills 列表存在 | 失败 = FAIL |
| R2 Skill Entry 完整性 | 每个条目包含 18 个必填字段（name/skill_id/category/skill_type/tier/source/description/dependencies/invocation/context_strategy/agent_compatibility/upstream/duplicates/refactor_plan/manifest/quality_gate/token_budget/lifecycle/review） | 缺失 = FAIL |
| R3 Manifest | manifest.status ∈ draft/migrated/validated；version = v1 | 非法 = FAIL |
| R4 Quality Gate | status ∈ PASS/WARN/FAIL；risk_level ∈ LOW/MEDIUM/HIGH；checks C1–C6 | 非法 = FAIL |
| R5 Token Budget | estimated_tokens/estimation_method/default_context_cost/context_mode；context_mode ∈ always_available/load_on_demand/manual_only | 缺失/非法 = FAIL |
| R6 Lifecycle | status ∈ Draft/Review/Experimental/Active/Deprecated/Archive | 非法 = FAIL |
| R7 Integrity | skill_id/name 唯一；skill_count 输出（`--expected-skills` 不一致 = WARN） | 重复 = FAIL |
| R8 Legacy Field | 检测 manifest_status/quality_gate_status/estimated_tokens/顶层 last_reviewed | 发现 = WARN |

## 退出码

| 退出码 | 含义 |
|---|---|
| 0 | PASS |
| 1 | WARN（如 Legacy field detected） |
| 2 | FAIL（或参数错误） |

## JSON 输出

```json
{
  "tool_version": "1.0.0",
  "registry_version": "v1.2",
  "checked_at": "",
  "registry_hash": "",
  "result": "PASS",
  "skills_checked": 18,
  "errors": [],
  "warnings": [],
  "checks": { "schema": "", "manifest": "", "quality_gate": "", "token_budget": "", "legacy_fields": "" }
}
```

## 测试

```bash
npm test
```

5 个用例：valid-registry（PASS）、missing-quality-gate（FAIL）、legacy-field（WARN）、duplicate-skill-id（FAIL）、invalid-enum（FAIL）。

## 集成位置

见 [REGISTRY_VALIDATION_FLOW.md](./REGISTRY_VALIDATION_FLOW.md)：skill-check → plan → **validator check** → review → apply → **validator check**。
