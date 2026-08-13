# Registry Validation Flow（未来集成流程）

> 日期：2026-08-06 | 描述 registry-validator v1 在整体流程中的位置。

## 1. 标准流程

```mermaid
graph LR
    A[skill-check CLI v1.1] -->|JSON| B[registry-updater plan]
    B -->|REGISTRY_UPDATE_PLAN| C[registry-validator check]
    C -->|PASS/WARN| D[人工 review]
    D -->|APPROVED| E[registry-updater apply]
    E -->|更新后 registry| F[registry-validator check]
    F -->|PASS| G[adapter-check / sync.ts]
```

## 2. 各阶段职责

| 阶段 | 工具 | 产出 | 门禁 |
|---|---|---|---|
| 技能校验 | skill-check CLI v1.1 | SKILL_CHECK_REPORT + JSON | C1–C6 |
| 计划生成 | registry-updater plan | REGISTRY_UPDATE_PLAN.{yaml,md,json} | Schema 校验（plan 层） |
| **Schema 门禁** | **registry-validator check** | 终端/JSON（result/errors/warnings） | R1–R8 |
| 人工审查 | 人工 | APPROVAL | 业务决策 |
| 应用 | registry-updater apply | REGISTRY_APPLY_REPORT | backup/hash/回滚 |
| **复核门禁** | **registry-validator check** | 同上 | R1–R8（apply 后） |
| 适配/同步 | adapter-check / sync.ts（未来） | 部署包 | risk_level/token_budget |

## 3. 集成规则

1. **apply 前置**：registry-updater apply 前必须 `registry-validator check` 为 PASS 或 WARN（FAIL 禁止 apply）。
2. **apply 后复核**：apply 完成后再次 `registry-validator check`，确保更新未破坏 v1.2 结构。
3. **sync/adapter 前置**：sync.ts 与 adapter-check 消费 registry 前，验证必须 PASS。
4. **幂等**：validator 只读，可随时重复执行；结果可归档为验证证据。

## 4. 当前状态

- 工具已就绪（5/5 测试通过）。
- 真实 registry 当前 FAIL（15 个未迁移技能缺 manifest/quality_gate/review；3 个已迁移缺 review）——门禁会阻止其在补齐前进入 apply/sync 流程。
