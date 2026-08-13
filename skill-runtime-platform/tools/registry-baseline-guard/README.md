# registry-baseline-guard v1

基于 `registry-baseline-v1.json` 的 Registry 变更自动基线比较门禁：apply 后比较当前 registry.yaml 与冻结基线，输出 PASS / WARN / BLOCK。

## 使用方法

```bash
baseline-guard compare \
  --baseline ~/Projects/user-skills/registry-baseline-v1.json \
  --registry ~/Projects/user-skills/registry.yaml \
  --schema ~/Projects/user-skills/registry-schema-v1.2.yaml \
  --report --out ./reports
```

选项：

| 选项 | 说明 |
|---|---|
| `--baseline <path>` | 冻结基线 JSON（必填） |
| `--registry <path>` | 当前 registry.yaml（必填） |
| `--schema <path>` | 可选：校验 schema_version 兼容性 |
| `--json` | 输出 JSON 到 stdout |
| `--report` | 生成 BASELINE_COMPARE_REPORT.md + baseline_compare.json |
| `--out <dir>` | 报告输出目录 |

## 检查项目（10 项）

registry hash / schema_version / skill_count / skill_id 增删 / current_path / skill_hash / skill_yaml_hash / lifecycle / quality_gate / token_budget。

## 结果与退出码

| 结果 | 退出码 | 含义 |
|---|---|---|
| PASS | 0 | 无风险变化 |
| WARN | 1 | 允许变化：AUTO_ALLOWED（manifest.*/quality_gate.*/token_budget.*）+ REVIEW_REQUIRED（lifecycle.status/review.*/skill 内容变化） |
| BLOCK | 2 | 阻断：skill 删除/增改、skill_id 修改、current_path 变化、schema 不兼容 |

## 与 registry-updater 集成

```text
skill-check → registry-updater plan → review → registry-updater apply
    → registry-validator → baseline-guard compare（本工具）
```

集成建议：apply 完成后立即运行 `baseline-guard compare`；BLOCK 时禁止继续（回滚或 review）；WARN 时记录 diff 后放行；PASS 时无需动作。人工字段（category/dependencies/invocation 等）变化不在 baseline v1 快照中，通过 skill_hash/skill_yaml_hash 间接暴露为 REVIEW_REQUIRED（完整字段级比对需 baseline v2）。

## CI 使用方式

```yaml
# GitHub Actions 示例（伪代码）
- run: baseline-guard compare --baseline registry-baseline-v1.json --registry registry.yaml --schema registry-schema-v1.2.yaml
  # 0 = PASS / 1 = WARN（可放行但需记录）/ 2 = BLOCK（失败）
```

建议：CI 中将 BLOCK（exit 2）设为硬失败，WARN（exit 1）设为需人工确认的软门禁。

## 测试

```bash
npm test
```

6 用例：test-no-change、test-token-update、test-quality-gate-update、test-skill-delete、test-manual-field-change、test-schema-change（全部通过）。

## 与 Baseline 的一致性说明

skill_hash 计算与冻结基线（Python dir_hash）保持完全一致（含 `__pycache__`、文件按字母序）；如未来重新生成基线，请同步维护本工具算法。
