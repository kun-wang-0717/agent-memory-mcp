# skill-check CLI v1.1 实现报告

> 日期：2026-08-06 | 状态：已实现，8/8 测试通过 | 范围：仅 `~/Projects/user-skills/tools/skill-check/`

## 1. 修改文件列表

| 文件 | 变化 |
|---|---|
| `package.json` | version 1.0.0 → 1.1.0；描述更新 |
| `src/token-checker.ts` | **重写**：TokenMode（ascii/cjk-weighted/auto）、statsOf、estimateTokens、resolveMode、contextCostOf；token/drift/预算一致性 warnings |
| `src/checker.ts` | **重写**：Warning/Recommendation/TokenBudget v1.1 类型、riskLevelOf、recommendationsFrom（P0/P1/P2）、runCheck 聚合 warnings |
| `src/structure-checker.ts` | 重写：C1/C6 输出结构化 warnings（structure 类型，含 reason/impact/mitigation） |
| `src/manifest-checker.ts` | CheckResult 增加 warnings 字段（C2/C3 为 PASS/FAIL，无 WARN） |
| `src/dependency-checker.ts` | C4 引用缺失时输出 dependency 类型 warning |
| `src/report-generator.ts` | **重写**：Markdown 增加 Risk Assessment / Token Estimation / Warnings / 排序 Recommendations；JSON v1.1 |
| `src/index.ts` | **重写**：新增 `--token-mode` 参数与校验、终端输出 Risk 行 |
| `tests/run-tests.mjs` | **重写**：3 个 v1 兼容用例 + 5 个 v1.1 用例 |
| `tests/examples/test-token-ascii/` | 新增：纯英文 token 夹具 |
| `tests/examples/test-token-cjk/` | 新增：中文加权 token 夹具（含 references/zh-guide.md 提升中文占比） |
| `README.md` | **重写**：token 模式、Warning 模型、JSON Schema、示例 |

## 2. v1 → v1.1 变化

| 维度 | v1 | v1.1 |
|---|---|---|
| Token 估算 | 仅 `字符数/4` | `--token-mode`：ascii（默认兼容）/ cjk-weighted / auto |
| WARN 结构 | 仅状态 | status + warning_type + message + reason + impact + mitigation |
| risk_level | 无 | LOW / MEDIUM / HIGH（HIGH=FAIL 或 SKILL.md>16KB；MEDIUM=large token 或外部依赖缺失；LOW=结构 WARN） |
| recommendations | 字符串列表 | `{priority: P0/P1/P2, action}` 排序输出 |
| JSON | result/checks/token_budget | + risk_level、warnings、recommendations、token_budget.estimation_method/context_cost |
| Markdown | Summary/C1-C6/Budget | + Risk Assessment、Token Estimation、Warnings（原因/影响/缓解）、排序 Recommendations |
| 兼容性 | — | v1 命令与 `--json` 行为不变（默认 ascii） |

## 3. Token 算法说明

| 模式 | 公式 | 中文占比阈值 |
|---|---|---|
| `ascii` | `round(chars / 4)` | — |
| `cjk-weighted` | `round(cjk × 1.8 + alnum × 0.25 + symbol × 0.1)` | — |
| `auto` | 中文占比 > 30% 选 cjk-weighted，否则 ascii | 0.30 |

字符分类：中文 = `\u4e00-\u9fff` + `\u3400-\u4dbf`；字母数字 = `[A-Za-z0-9]`；其余为符号。

验证：test-token-ascii（字符数/4 精确匹配）、test-token-cjk（权重公式精确匹配）、test-token-auto（中文夹具 → cjk-weighted；英文夹具 → ascii）均通过。

## 4. Warning 模型变化

- `warning_type` 枚举：`token` / `dependency` / `structure` / `compatibility` / `configuration`。
- 每个 WARN 输出五元组：message / reason / impact / mitigation。
- 实例（etf-trading-analyst, cjk-weighted）：
  - C5 token：`Skill total token large` → 缓解 `manual_only 禁止默认加载；拆分 references；default_context_cost=0`
  - C5 configuration：`estimated_tokens 声明与实测不一致` → 缓解 `统一 token 估算口径并同步 skill.yaml`

## 5. 测试结果

`npm test`：**8/8 通过**（`tsc --noEmit` 通过）：

| 用例 | Result | Risk | 结论 |
|---|---|---|---|
| test-valid-skill（financial-data-validation） | WARN | LOW | PASS |
| test-large-skill（etf-trading-analyst） | WARN | LOW | PASS |
| test-fail-missing-manifest | FAIL | HIGH | PASS |
| test-token-ascii | WARN | LOW | PASS |
| test-token-cjk | WARN | LOW | PASS |
| test-token-auto | PASS | LOW | PASS |
| test-warning-mitigation（etf, cjk-weighted） | WARN | MEDIUM | PASS |
| test-json-schema | WARN | LOW | PASS |

详见 [SKILL_CHECK_TEST_REPORT.md](./SKILL_CHECK_TEST_REPORT.md)。

## 6. 兼容性说明

- `skill-check <skill-path>` 与 `--json` 行为与 v1 完全一致（默认 `--token-mode ascii`）。
- 退出码语义不变：0=PASS / 1=WARN / 2=FAIL；新增非法 `--token-mode` 也返回 2。
- JSON 为向后兼容扩展（新增字段，不删除旧字段）；`result`/`checks` 结构保留。

## 7. 后续建议

1. **口径统一**：在允许修改 skill.yaml 的任务中，将三个已迁移技能的 `estimated_tokens` 更新为 `cjk-weighted` 口径，消除 C5 漂移 WARN；或由 registry updater 按 `estimation_method` 自动回填。
2. **接入 registry updater**：消费 v1.1 JSON（risk_level / quality_gate_status / token_budget）自动更新 registry 治理字段。
3. **接入 adapter-check**：C4 dependency warnings 与 C5 token budget 作为 adapter-check 输入。
4. **扩展用例**：always_available+large 冲突夹具、空目录夹具、非法枚举夹具。
5. **npm link** 全局安装，方便任意目录调用。
