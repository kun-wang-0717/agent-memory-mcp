# Registry Updater v1 实现报告

> 日期：2026-08-06 | 状态：已实现，5/5 测试通过 | 范围：仅 `~/Projects/user-skills/tools/registry-updater/`

## 1. 架构

```
skill-check CLI v1.1 JSON ──► mapper.ts（JSON → Registry v1.2 治理字段）
                                 │
registry.yaml（只读）─────────────┼──► validator.ts（Schema 校验）
skill.yaml（可选，只读）───────────┤         │
                                 ▼         ▼
                            diff-generator.ts（变更 + 人工冲突检测）
                                 │
                                 ▼
                            updater.ts（buildPlan 编排）
                                 │
                                 ▼
                            index.ts（CLI → YAML/MD/JSON 计划）
```

目录结构：`src/{index, updater, mapper, validator, diff-generator}.ts`、`schemas/registry-schema-v1.2.yaml`、`tests/`、`README.md`。

## 2. 输入输出

| 输入 | 说明 |
|---|---|
| `--registry` | registry.yaml（**只读**，含 v1.1 旧字段名兼容） |
| `--check` | skill-check CLI v1.1 `--json` 输出 |
| `--skill-yaml`（可选） | skill.yaml，用于人工字段冲突检测 |
| `--out` / `--json` | 输出目录 / stdout JSON |

| 输出 | 说明 |
|---|---|
| `REGISTRY_UPDATE_PLAN.yaml` | changes（field/old/new/source/reason）+ manual_review + validation |
| `REGISTRY_UPDATE_PLAN.md` | 输入信息/修改统计/字段变化/自动与人工字段/风险 |
| `REGISTRY_UPDATE_PLAN.json` | 供未来 sync.ts 消费 |

## 3. 更新规则

- **自动**：`manifest.status`（PASS/WARN → validated）、`manifest.version`、`quality_gate.*`（status/risk_level/checked_by/checked_at/checks/warnings/recommendations）、`token_budget.*`。
- **人工保护**：category / dependencies / invocation / context_strategy / agent_compatibility / upstream / lifecycle.status / review 不会被自动修改。
- **冲突**：token → `skill-check > skill.yaml > registry 旧值`；人工字段不一致 → `MANUAL_REVIEW_REQUIRED`（仅报告，不修改）。
- **幂等**：同一 JSON 对已更新 registry 二次执行 changes=0（测试验证）。
- **Schema 门禁**：`validateGovernance` 校验治理字段枚举/结构；FAIL 时 `summary.validation=FAIL`、退出码 1、禁止生成 apply 结果。

## 4. 安全限制

- plan 命令**永不写 registry.yaml**（dry-run 为唯一行为）。
- `apply` 命令返回 `NOT_IMPLEMENTED`（预留接口，v1 不实现）。
- 未执行 sync.ts、未创建部署包、未修改任何 Skill/Adapter/Agent 配置。

## 5. 测试结果（5/5 通过；tsc --noEmit 通过）

| 用例 | 验证点 |
|---|---|
| test-auto-fields-update | quality_gate.status/risk_level/checks/warnings/recommendations、token_budget.estimation_method、manifest.status=validated 映射正确 |
| test-manual-field-protection | changes 中不包含任何人工字段 |
| test-idempotent | 应用变更后的 registry 二次执行 → 0 diff |
| test-schema-validation | 非法 risk_level → validation=FAIL、退出码 1、禁止 apply |
| test-conflict-detection | skill.yaml 与 registry 人工字段不一致 → MANUAL_REVIEW_REQUIRED |

实机验证（只读）：对真实 `registry.yaml` + etf-trading-analyst 的 skill-check JSON（cjk-weighted）生成计划：9 项自动变更（manifest.status migrated→validated、quality_gate 新增、token_budget 更新），validation=PASS，registry 未被修改。

## 6. 后续建议

1. **apply 实现**：另立任务实现 `registry-updater apply`（应用 plan 到 registry，先备份+hash，失败回滚）。
2. **批量模式**：支持多 skill-check JSON 批量生成计划。
3. **adapter-check 联动**：将 plan 的 token_budget/quality_gate 输出作为 adapter-check 输入。
4. **schema 共享**：registry-updater 与 skill-check 共用同一份 `registry-schema-v1.2.yaml`（当前为各自副本，建议抽公共包）。
5. **CI 接入**：在 registry 更新流程中强制先 plan（dry-run）再人工审批 apply。
