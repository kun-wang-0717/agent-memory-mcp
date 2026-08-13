# Registry Updater Apply v1 实现报告

> 日期：2026-08-06 | 状态：已实现，11/11 测试通过（plan 5 + apply 6） | 范围：仅 `~/Projects/user-skills/tools/registry-updater/`

## 1. 架构

新增 `src/apply.ts`（applyPlan 编排），`src/index.ts` 增加 `apply` 命令；`plan` 命令与既有测试未改动。

```
REGISTRY_UPDATE_PLAN.yaml ──► applyPlan（src/apply.ts）
registry.yaml（应用目标）         │
                                ├─ 1. confirm 检查（--confirm）
                                ├─ 2. YAML 解析（失败→禁止修改）
                                ├─ 3. plan schema（validation=PASS / skills 非空）
                                ├─ 4. 允许字段 + skill_id 存在 + manual_review 为空
                                ├─ 5. 幂等过滤（当前值==new → 跳过）
                                ├─ 6. dry-run（只模拟）
                                ├─ 7. 备份（backup/*.bak + *.sha256）
                                ├─ 8. 应用（hash 异常检测 + 写入后解析校验）
                                └─ 失败 → 自动回滚 + ROLLBACK_REPORT
```

## 2. Apply 流程

`skill-check` → `plan` → `review` → `apply`：apply 只接受已审核的 plan 文件（`--plan`），不接受直接 skill-check JSON。

CLI：`registry-updater apply --registry <path> --plan <plan.yaml> [--backup-dir ./backup] [--confirm] [--dry-run]`

## 3. 安全机制

| 机制 | 实现 |
|---|---|
| 默认保护 | 无 `--confirm` → `CONFIRMATION_REQUIRED`（退出码 2，不写文件） |
| plan 驱动 | 只接受 plan 文件；plan validation 非 PASS 直接拒绝 |
| 字段白名单 | 仅 `manifest.status`、`manifest.version`、`quality_gate.*`、`token_budget.*` |
| 人工字段禁止 | category/dependencies/invocation/context_strategy/agent_compatibility/upstream/lifecycle.status/review 任一出现即 FAILED |
| skill_id 校验 | 变更目标必须存在于 registry，否则 FAILED |
| manual_review 门禁 | plan 中任何 MANUAL_REVIEW_REQUIRED 未解决即拒绝 apply |
| 幂等 | 当前值 == plan.new 的字段跳过；全跳过 → ALREADY_APPLIED |

## 4. Backup 机制

- 备份目录：`--backup-dir`（默认 `./backup`）。
- 文件：`registry.yaml.<ISO时间戳>.bak`（原文件副本）+ `registry.yaml.<ISO时间戳>.sha256`（before hash）。
- 仅在存在实际变更时创建备份（幂等 ALREADY_APPLIED 不产生备份）。

## 5. Rollback 机制

触发条件：

- registry 在备份后被修改（HASH_ANOMALY 重新校验）。
- 写入失败（含测试注入 `REGISTRY_UPDATER_TEST_FAIL_AFTER_BACKUP=1` 模拟）。
- 写入后 YAML 解析失败。

动作：用 `.bak` 覆盖 registry → 生成 `REGISTRY_APPLY_ROLLBACK_REPORT.md`（触发原因/恢复来源/恢复后 hash）→ 返回 FAILED。

> 注：`REGISTRY_UPDATER_TEST_FAIL_AFTER_BACKUP` 为测试专用注入环境变量，仅用于确定性验证回滚路径。

## 6. 测试结果（11/11 通过；tsc --noEmit 通过）

| 用例 | 验证点 |
|---|---|
| test-apply-success | 自动字段写入 registry + 审计报告生成 |
| test-backup-created | `.bak` 与 `.sha256` 存在 |
| test-manual-field-block | 人工字段 → FAILED，registry 未改、无备份 |
| test-rollback | 注入写入失败 → 自动恢复 + ROLLBACK_REPORT |
| test-idempotent-apply | 二次 apply → ALREADY_APPLIED（0 changes） |
| test-confirm-required | 无 --confirm → CONFIRMATION_REQUIRED（退出码 2） |
| （plan 5 个原有用例） | 全部继续通过，plan 功能未受影响 |

所有测试使用 `tests/fixtures/`，未对真实 registry.yaml 执行 apply。

## 7. 限制

1. 单次命令处理一个 registry 文件；多技能变更已支持（changes 可跨 skill）。
2. 回滚触发为确定性场景（hash 异常/写失败/解析失败）；磁盘级故障（如备份丢失）不在自动恢复范围。
3. 不执行 sync.ts、不部署、不修改 Skill/Adapter/Agent 配置。
4. 审计报告写入备份目录（`REGISTRY_APPLY_REPORT.md`），便于与备份归档。
