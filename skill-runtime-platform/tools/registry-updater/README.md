# registry-updater v1

Registry Updater v1：消费 skill-check CLI v1.1 JSON，按 Registry Schema v1.2 规则生成 registry.yaml 更新计划。**dry-run first**：默认（且唯一）行为是生成计划，永不修改 registry.yaml。

## 安装

```bash
cd ~/Projects/user-skills/tools/registry-updater
npm install
```

## 使用

```bash
registry-updater plan \
  --registry registry.yaml \
  --check skill-check-result.json \
  [--skill-yaml skill.yaml] \
  [--out ./plans]
```

输出（写入 `--out` 目录，默认当前目录）：

- `REGISTRY_UPDATE_PLAN.yaml` — 机器可读计划（changes/manual_review/validation）
- `REGISTRY_UPDATE_PLAN.md` — 人类可读报告
- `REGISTRY_UPDATE_PLAN.json` — 供未来 sync.ts 消费

### apply（v1）

将已审核的 plan 应用到 registry.yaml（流程：skill-check → plan → review → apply）：

```bash
registry-updater apply \
  --registry registry.yaml \
  --plan REGISTRY_UPDATE_PLAN.yaml \
  --backup-dir ./backup \
  --confirm
```

- `--confirm` 必填；缺失返回 `CONFIRMATION_REQUIRED`（不写文件）。
- `--dry-run`：只模拟，不写文件、不备份。
- 应用前备份到 `--backup-dir`（默认 `./backup`）：`registry.yaml.<timestamp>.bak` + `.sha256`。
- 校验：plan validation=PASS、skill_id 存在、变更字段仅限 `manifest./quality_gate./token_budget.`；人工字段（category/dependencies/invocation/context_strategy/agent_compatibility/upstream/lifecycle.status/review）一律禁止。
- 审计：生成 `REGISTRY_APPLY_REPORT.md`（执行时间/plan/修改统计/backup 路径/before+after hash/changes/validation）。
- 回滚：写入失败、hash 异常或写入后解析失败时自动恢复 backup，并生成 `REGISTRY_APPLY_ROLLBACK_REPORT.md`。
- 幂等：同一 plan 第二次执行为 `ALREADY_APPLIED`（0 changes）。

## 自动更新字段（skill-check 写入）

`manifest.status`（PASS/WARN → validated）、`manifest.version`、`quality_gate.*`（status/risk_level/checked_by/checked_at/checks/warnings/recommendations）、`token_budget.*`。

## 禁止自动修改（人工字段）

`category`、`dependencies`、`invocation`、`context_strategy`、`agent_compatibility`、`upstream`、`lifecycle.status`、`review`。

## 冲突处理

- token：`skill-check > skill.yaml > registry 旧值`（skill-check 权威，diff 记录 reason）。
- 人工字段：检测到 skill.yaml 与 registry 不一致时报告 `MANUAL_REVIEW_REQUIRED`，不自动修改。

## 安全与幂等

- 只读 registry：plan 命令永远不写 registry.yaml。
- Schema 校验：写入前按 `schemas/registry-schema-v1.2.yaml` 校验治理字段；失败（validation=FAIL）时禁止生成 apply 结果，退出码 1。
- 幂等：同一 JSON 对已更新 registry 二次执行无 diff。

## 退出码

| 退出码 | 含义 |
|---|---|
| 0 | 计划已生成（validation PASS） |
| 1 | Schema 校验失败（禁止 apply） |
| 2 | 参数错误 / apply 未实现 |

## 测试

```bash
npm test
```

11 个用例：

- plan（5）：test-auto-fields-update、test-manual-field-protection、test-idempotent、test-schema-validation、test-conflict-detection
- apply（6）：test-apply-success、test-backup-created、test-manual-field-block、test-rollback、test-idempotent-apply、test-confirm-required
