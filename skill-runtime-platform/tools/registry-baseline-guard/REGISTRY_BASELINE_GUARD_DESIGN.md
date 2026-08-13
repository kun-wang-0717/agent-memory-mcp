# Registry Baseline Guard v1 设计

> 日期：2026-08-06 | 性质：基于 registry-baseline-v1.json 的 Registry 变更自动基线比较门禁

## 1. 输入 / 输出

### 输入

- `registry-baseline-v1.json`（冻结基线快照）
- 当前 `registry.yaml`
- 可选 `registry-schema-v1.2.yaml`（校验 schema_version）

### 输出

- `BASELINE_COMPARE_REPORT.md`（人类可读）
- `baseline_compare.json`（机器可读，供 CI/流水线消费）

## 2. 检查项目（10 项）

| # | 检查 | 来源 | 判定 |
|---|---|---|---|
| 1 | registry hash | baseline.registry.sha256 vs 当前文件 | CHANGED/UNCHANGED（触发项） |
| 2 | schema_version | --schema 的 schema_version vs baseline | 不一致 = BLOCK |
| 3 | skill_count | baseline.registry.skill_count vs 当前 | 不一致 = BLOCK |
| 4 | skill_id 增删 | baseline.skills[].skill_id vs 当前 | 增/删 = BLOCK |
| 5 | Skill path 变化 | baseline.skills[].current_path vs 当前条目 | 变化 = BLOCK |
| 6 | skill_hash 变化 | 重新计算目录 hash vs baseline | 变化 = REVIEW_REQUIRED |
| 7 | skill_yaml_hash 变化 | 重新计算 skill.yaml hash vs baseline | 变化 = REVIEW_REQUIRED |
| 8 | lifecycle 变化 | baseline.lifecycle_status vs 当前 lifecycle.status | 变化 = REVIEW_REQUIRED |
| 9 | quality_gate 变化 | baseline.quality_gate_status vs 当前 | 变化 = AUTO_ALLOWED |
| 10 | token_budget 变化 | baseline.token_budget vs 当前 | 变化 = AUTO_ALLOWED |

## 3. Diff 分类

| 分类 | 字段 | 结果 |
|---|---|---|
| AUTO_ALLOWED | manifest.*、quality_gate.*、token_budget.* | WARN（exit 1） |
| REVIEW_REQUIRED | lifecycle.status、review.*、skill_hash、skill_yaml_hash | WARN（exit 1） |
| BLOCKED | skill_id、current_path、dependencies、invocation、category、skill_count、schema_version | BLOCK（exit 2） |

> 说明：baseline v1 快照未包含 category/dependencies/invocation 等人工字段；这些字段的变化通过 skill_hash/skill_yaml_hash 间接暴露为 REVIEW_REQUIRED，或由技能迁移流程的 review 显式记录。完整的人工字段级比对需 baseline v2 扩展快照字段。

## 4. 结果与退出码

| 结果 | 退出码 | 含义 |
|---|---|---|
| PASS | 0 | 无风险变化 |
| WARN | 1 | 允许变化（quality_gate/token_budget/manifest metadata/lifecycle/review/skill 内容） |
| BLOCK | 2 | 阻断（skill 删除/增改、path 变化、schema 不兼容） |

## 5. 与流程集成

`skill-check → plan → review → apply → validator → baseline compare`：apply 后运行 baseline-guard，BLOCK 时禁止继续（回滚或 review）；WARN 时记录 diff 后放行。
