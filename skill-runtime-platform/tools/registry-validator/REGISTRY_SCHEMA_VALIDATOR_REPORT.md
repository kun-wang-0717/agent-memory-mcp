# Registry Schema Validator v1 实现报告

> 日期：2026-08-06 | 状态：已实现，5/5 测试通过 | 性质：只读验证门禁（不修改任何文件）

## 1. 实现范围

- 位置：`~/Projects/user-skills/tools/registry-validator/`
- 技术：Node.js ≥ 22（原生 TS）+ TypeScript + js-yaml（唯一运行时依赖）。
- 模块：`src/{index, validator, schema-loader, registry-checker, report-generator}.ts`、`schemas/registry-schema-v1.2.yaml`（捆绑副本）、`tests/`。
- 只读：输入 registry.yaml 与 schema，输出终端摘要 / JSON / 退出码，不写任何文件。

## 2. 检查规则（R1–R8）

| 规则 | 内容 | 判定 |
|---|---|---|
| R1 | YAML 解析、根结构、user_skills 列表 | FAIL |
| R2 | 18 个必填字段（含 manifest/quality_gate/token_budget/lifecycle/review） | FAIL |
| R3 | manifest.status（draft/migrated/validated）、version=v1 | FAIL |
| R4 | quality_gate.status（PASS/WARN/FAIL）、risk_level（LOW/MEDIUM/HIGH）、checks C1–C6 | FAIL |
| R5 | token_budget 四字段 + context_mode 枚举 | FAIL |
| R6 | lifecycle.status（Draft…Archive） | FAIL |
| R7 | skill_id/name 唯一；skill_count 输出（--expected-skills 不一致 WARN） | 重复 FAIL |
| R8 | legacy 字段（manifest_status/quality_gate_status/estimated_tokens/顶层 last_reviewed） | WARN |

## 3. 测试结果（5/5 通过；tsc --noEmit 通过）

| 夹具 | 期望 | 实际 |
|---|---|---|
| valid-registry.yaml | PASS（exit 0） | PASS / 0 ✅ |
| missing-quality-gate.yaml | FAIL（exit 2） | FAIL / 2 ✅ |
| legacy-field.yaml | WARN（exit 1） | WARN / 1 ✅ |
| duplicate-skill-id.yaml | FAIL（exit 2） | FAIL / 2 ✅ |
| invalid-enum.yaml | FAIL（exit 2） | FAIL / 2 ✅ |

## 4. CLI 示例

```text
$ registry-validator check --registry registry.yaml --schema registry-schema-v1.2.yaml --expected-skills 18
Registry Schema Validation
Result: FAIL
Skills: 18
Errors: 66
Warnings: 0
```

真实 registry 验证结果（2026-08-06）：**FAIL**——门禁正确识别：

- 3 个已迁移技能（fdv/futures/etf）：manifest/quality_gate/token_budget ✅，但缺 `review`（人工字段，apply 未创建）。
- 15 个未迁移技能：缺 `manifest`、`quality_gate`、`review`（待各自 Manifest 迁移）。

> 结论：当前 registry.yaml 尚未完全满足 v1.2 Gate，验证器会阻止其在未补齐前进入 apply/sync/adapter 流程——这是门禁的预期行为。

## 5. 限制

1. R2 将 `review` 列为必填；`review` 是人工字段，3 个已迁移技能因未创建 review 而 FAIL（需要人工补填或调整 Schema 语义）。
2. 数量校验（18）仅通过 `--expected-skills` 显式启用，默认只报告 skill_count。
3. 验证为静态结构校验；不检查值语义（如 token_budget 与 skill.yaml 一致性，属于 skill-check 职责）。
4. 未做任何写操作：registry、schema、Skill、Adapter、Agent 配置均未被修改。

## 6. 后续建议

1. **补齐 review 字段**：为 18 个技能补 `review{}`（人工字段），使真实 registry 通过 R2。
2. **15 个技能 Manifest 迁移**：迁移后补 manifest/quality_gate，消除 FAIL。
3. **门禁接入**：将 validator 作为 registry-updater apply / 未来 sync 的前置校验（见 REGISTRY_VALIDATION_FLOW.md）。
