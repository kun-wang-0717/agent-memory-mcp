# Skill Quality Gate 规范（skill-check）

> 版本：v1.0 | 日期：2026-08-06 | 性质：设计规范（不实现检查器）

## 1. 目标

`skill-check` 用于检查新 Skill 是否满足 [SKILL_MANIFEST_v1](./SKILL_MANIFEST_v1.md) 与上下文预算要求，输出 `SKILL_CHECK_REPORT.md`，作为生命周期状态转换（Review → Experimental → Active）的门禁。

## 2. 检查项与阈值

### C1 目录结构

| 检查 | 判定 |
|---|---|
| 根目录存在 `SKILL.md` | 必填，缺失 = FAIL |
| 根目录存在 `skill.yaml` | 必填，缺失 = FAIL |
| 根目录存在 `README.md` | 必填，缺失 = FAIL |
| `references/` / `scripts/` / `tests/` 目录 | 建议存在；knowledge 型缺 tests 允许，其余缺失 = WARN |
| `skill.yaml` 中 `name` 与目录名一致 | 不一致 = FAIL |

### C2 skill.yaml 完整性

| 检查 | 判定 |
|---|---|
| 必填字段齐全（见 Manifest §3） | 缺失 = FAIL |
| 枚举值合法（category/type/tier/owner/lifecycle/refactor/quality） | 非法 = FAIL |
| `skill_id` 格式 `usr-<category>-<name>` | 不匹配 = FAIL |
| `version` 为合法 SemVer | 非法 = FAIL |
| `agents.supported` 合法 | 非法 = FAIL |

### C3 必设字段

| 字段 | 判定 |
|---|---|
| `version` 已设置 | 缺失/0.0.0 = FAIL |
| `lifecycle.status` 已设置 | 缺失 = FAIL |
| `invocation.mode` + `disable_model_invocation` 已设置且一致 | 缺失或矛盾（manual 但 false）= FAIL |
| `context.strategy` / `estimated_tokens` / `context_cost` / `token_budget` 已设置 | 缺失 = FAIL |

一致性：`mode: manual` 必须 `disable_model_invocation: true`；`strategy: always_available` 不得 `context_cost: large`。

### C4 Token 风险

| 条件 | 判定 |
|---|---|
| `estimated_tokens` < 5k | PASS（small） |
| 5k ≤ estimated_tokens ≤ 15k | WARN（medium）：检查 SKILL.md 是否已瘦身 |
| estimated_tokens > 15k | WARN：必须已有 references 拆分；若 SKILL.md 内嵌大知识 → FAIL |
| `context_cost: large` 且 `strategy: always_available` | FAIL |
| `token_budget.default_context_cost` > 8k | WARN |

### C5 SKILL.md 体量（过大检查）

| SKILL.md 大小 | 判定 |
|---|---|
| ≤ 8 KB（约 ≤ 2k tokens） | PASS（目标值） |
| 8–16 KB | WARN：建议把固定知识移入 references |
| > 16 KB（约 > 4k tokens） | FAIL：必须拆分 references 后才能发布 |

辅助规则：references 单文件建议 ≤ 8k tokens（超过 = WARN）；scripts 内不允许长文（超过 20 行注释/说明 = WARN）。

### C6 外部依赖

| 条件 | 判定 |
|---|---|
| 无外部依赖 | PASS |
| `dependencies.tools` / `mcp` / `skills` 非空 | 必填说明（README 或 limitations），缺失说明 = WARN |
| `owner != user_created` 且 `upstream` 缺 url/version/license | FAIL |
| `dependencies.mcp` 引用未知 MCP | WARN（注册表人工确认） |
| 依赖 `skills` 引用不存在的 `skill_id` | FAIL |

## 3. 结果分级

每项输出 PASS / WARN / FAIL：

| 级别 | 含义 | 门禁影响 |
|---|---|---|
| PASS | 符合规范 | 无 |
| WARN | 可发布但需注意 | 进入 Experimental 前需人工确认；进入 Active 前需处理或书面豁免 |
| FAIL | 不符合规范 | 阻止发布（不得进入 Experimental / Active） |

## 4. SKILL_CHECK_REPORT.md 输出格式

```markdown
# SKILL_CHECK_REPORT

- skill_id: <skill_id>
- version: <version>
- 检查时间: <YYYY-MM-DD>
- 结论: <PASS | WARN | FAIL>

## C1 目录结构: PASS
...
## C2 skill.yaml 完整性: PASS
## C3 必设字段: PASS
## C4 Token 风险: WARN
- estimated_tokens=16920（large），已确认 references 拆分
## C5 SKILL.md 体量: PASS
- 6.1 KB
## C6 外部依赖: WARN
- mcp: FTShare（需确认可用性）

## 汇总
- PASS: 4 | WARN: 2 | FAIL: 0
- 结论: 允许进入 Experimental（WARN 需确认）
```

## 5. Gate 策略

| 阶段 | 要求 |
|---|---|
| Review → Experimental | 无 FAIL；WARN 已确认 |
| Experimental → Active | 无 FAIL；`quality.review_status=reviewed`；`test_status != failed`；C4/C5 无未豁免 WARN |
| Active 保持 | 每次版本升级重跑 skill-check |

## 6. 建议的检查工具形态（不实现）

`skill-check <skill-dir>`：解析 skill.yaml → 统计目录 tokens → 校验字段/枚举/一致性 → 生成报告。输出 JSON（供工具消费）+ `SKILL_CHECK_REPORT.md`（供人阅读）。退出码：0=全 PASS，1=有 WARN，2=有 FAIL。
