# REGISTRY_CHANGE_POLICY_V1

> 基线：registry-baseline-v1.json（content_hash: 5f039cc29bd6c5bc8bc082b49040342a3d6f2f195c993b939a9042b05fb8fa7a）

## 强制流程
```
skill-check（技能变更验证）
    ↓
registry-updater plan（生成计划）
    ↓
人工 review（APPROVED）
    ↓
registry-updater apply（--confirm + backup + hash）
    ↓
registry-validator（PASS/WARN）
    ↓
baseline compare（与 registry-baseline-v1.json 比对）
```

## 禁止
- 直接编辑 registry.yaml。
- 绕过 plan/apply 直接修改 registry。
- 未通过 skill-check 的技能进入 registry。

## 例外
- 人工字段（category/dependencies/invocation/lifecycle/review 等）变更需显式批准，并在 review 记录。
- 基线更新（技能迁移/新增）需重新生成 baseline 快照。