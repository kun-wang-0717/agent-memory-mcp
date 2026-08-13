# SKILL_CHECK_TEST_REPORT（v1.1）

> 日期：2026-08-06 | 工具：skill-check v1.1.0 | 命令：`npm test`

## 1. 测试用例

| 用例 | Result | Risk | 结论 |
|---|---|---|---|
| test-valid-skill | WARN | LOW | PASS |
| test-large-skill | WARN | LOW | PASS |
| test-fail-missing-manifest | FAIL | HIGH | PASS |
| test-token-ascii | WARN | LOW | PASS |
| test-token-cjk | WARN | LOW | PASS |
| test-token-auto | WARN | LOW | PASS |
| test-warning-mitigation | WARN | MEDIUM | PASS |
| test-json-schema | WARN | LOW | PASS |

## 2. 结果明细

### test-valid-skill
- 说明: financial-data-validation（已迁移 Manifest 的规范类技能）
- Result: WARN | Risk: LOW | 退出码: 1
- 结论: PASS

### test-large-skill
- 说明: etf-trading-analyst（大 token 技能）
- Result: WARN | Risk: LOW | 退出码: 1
- 结论: PASS

### test-fail-missing-manifest
- 说明: 模拟缺 skill.yaml（夹具目录）
- Result: FAIL | Risk: HIGH | 退出码: 2
- 结论: PASS

### test-token-ascii
- 说明: ascii token 模式（characters/4）
- Result: WARN | Risk: LOW | 退出码: 1
- 结论: PASS

### test-token-cjk
- 说明: cjk-weighted token 模式（中文 1.8 / 字母数字 0.25 / 符号 0.1）
- Result: WARN | Risk: LOW | 退出码: 1
- 结论: PASS

### test-token-auto
- 说明: auto 模式自动选择（中文>30% → cjk-weighted；纯英文 → ascii）
- Result: WARN | Risk: LOW | 退出码: 0
- 结论: PASS

### test-warning-mitigation
- 说明: WARN 结构含原因/影响/缓解措施（etf-trading-analyst, cjk-weighted）
- Result: WARN | Risk: MEDIUM | 退出码: 1
- 结论: PASS

### test-json-schema
- 说明: JSON v1.1 Schema 完整性（financial-data-validation）
- Result: WARN | Risk: LOW | 退出码: 1
- 结论: PASS

## 3. 结论
- 8/8 通过。
- v1 兼容用例（3 个）与 v1.1 新用例（5 个）全部通过。
- token 三模式（ascii / cjk-weighted / auto）、Warning 缓解结构、JSON v1.1 Schema、risk_level 均验证通过。