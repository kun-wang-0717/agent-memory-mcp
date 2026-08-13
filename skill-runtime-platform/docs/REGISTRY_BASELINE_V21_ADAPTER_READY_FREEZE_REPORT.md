# REGISTRY_BASELINE_V21_ADAPTER_READY_FREEZE_REPORT

## 1. 冻结目的
Adapter Ready 基线：registry 上下文语义统一（context_strategy=manual_only 18/18），作为 Adapter 实例化与部署门禁的官方基线。

## 2. registry hash
`60bfec18e0ec10c081708d8ac8999e847f86754035ad99f7b8c04a326766d380`

## 3. schema hash
`2782978ee9dae779640de0f8021d3b3229536996e48a30e9f98cceccd13e6810`

## 4. content_hash
`7b3c4ab267a14137b13bb40577b4e9fb544296700f0b07acc90e07780ac88a5a`

## 5. skill_count
18

## 6. context_strategy 状态
manual_only 18/18

## 7. validator 结果
PASS（Errors 0 / Warnings 0）

## 8. guard 结果（v2.1 baseline vs registry）
PASS（changes 0，blocked 0）

## 9. adapter-check 结果
WARN（A4/A5 mismatch 0；A3 MEDIUM WARN 允许）

## 10. 与 v2 基线差异
- baseline_version v2 → v2.1；skills 增加 context_strategy 字段（全部 manual_only）。
- 新增 metadata（purpose=adapter_ready、created_at、工具版本）。
- registry hash 由 v2 的 624fb97f 更新为归一后的 60bfec18。

## 11. 回滚策略
- 保留 v2（registry-baseline-v2.json）与 v2.1 两份基线；回滚 registry 时对应切换基线。

## 12. 后续 Adapter 实例化建议
- 以 v2.1 为 guard 默认基线；adapter-check 通过（A4/A5=0）后按 skill-agent-map 启用技能。
- A3 MEDIUM 风险技能部署前确认；review.* 更新走 guard --approved-manual-fields/review 流程。