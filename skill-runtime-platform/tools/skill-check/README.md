# skill-check v1.1

Skill Manifest v1 / Quality Gate C1–C6 本地验证 CLI。**只验证，不部署**：工具只读取 Skill 目录并输出检查报告，不修改任何 Skill、不执行依赖、不触碰 Agent 配置。

## 安装方式

要求 Node.js ≥ 22.18（原生运行 TypeScript）。

```bash
cd ~/Projects/user-skills/tools/skill-check
npm install
```

全局注册（可选）：

```bash
npm link
```

## 使用方式

```bash
skill-check <skill-path> [options]
```

示例：

```bash
skill-check ~/.codex/skills/futures-market-analysis
skill-check ./skill --json
skill-check ./skill --token-mode cjk-weighted
skill-check ./skill --token-mode auto --out ./reports
skill-check ./skill --registry ~/Projects/user-skills/registry.yaml
```

### 选项

| 选项 | 说明 |
|---|---|
| `--json` | 输出 JSON v1.1 到 stdout |
| `--token-mode <mode>` | token 估算模式：`ascii`（默认，v1 兼容）/ `cjk-weighted` / `auto` |
| `--out <dir>` | 报告输出目录（默认当前目录，文件名 `SKILL_CHECK_REPORT.md`） |
| `--registry <path>` | 可选 registry.yaml，用于校验 `dependencies.skills` 引用 |
| `--no-report` | 不生成 Markdown 报告 |
| `--version` / `--help` | 版本 / 帮助 |

## Token 估算模式（v1.1）

| 模式 | 规则 | 适用 |
|---|---|---|
| `ascii` | `字符数 / 4`（v1 默认行为，保持兼容） | 英文为主的技能 |
| `cjk-weighted` | 中文字符 × 1.8 + 英文/数字 × 0.25 + 符号 × 0.1 | 中文为主的技能 |
| `auto` | 中文字符比例 > 30% 用 cjk-weighted，否则 ascii | 不确定时自动选择 |

> 说明：`cjk-weighted` 能更准确反映中英混合内容的上下文占用（1 个中文字符 ≈ 1.8 token，而 `ascii` 只按 1/4 计）。三个已迁移技能（financial-data-validation / futures-market-analysis / etf-trading-analyst）的 skill.yaml 使用中文加权口径，因此默认 `ascii` 下会出现 C5 漂移 WARN——这是预期行为，使用 `--token-mode cjk-weighted` 或 `auto` 即可对齐。

## 检查规则（C1–C6）

| 检查 | 规则 |
|---|---|
| C1 Structure | `SKILL.md` 缺失 = FAIL；`skill.yaml` 缺失 = FAIL；`README.md` 缺失 = WARN；可选目录缺失 = WARN |
| C2 Manifest | 必填字段与枚举合法性（见 `schemas/skill-manifest.schema.yaml`）；缺失/非法 = FAIL |
| C3 Invocation | `mode=manual` 必须 `disable_model_invocation=true`；`always_available` 不得 `context_cost=large`；冲突 = FAIL |
| C4 Dependencies | 静态检查 skills/tools/mcp；引用 Skill 不存在 = FAIL；**不执行依赖** |
| C5 Size/Token | SKILL.md ≤8KB PASS / 8–16KB WARN / >16KB FAIL；tokens 按 `--token-mode` 估算；预算口径漂移 = WARN |
| C6 References | 引用路径不存在 = FAIL；空目录 = WARN；文件存在 = PASS |

## Warning 模型（v1.1）

每个 WARN 都带结构化原因与缓解措施：

```json
{
  "check": "C5",
  "warning_type": "token",
  "message": "Skill total token large",
  "reason": "estimated_tokens≈22,908（>15,000）",
  "impact": "若默认加载将显著占用上下文窗口",
  "mitigation": "manual_only 禁止默认加载；拆分 references；default_context_cost=0"
}
```

`warning_type` 枚举：`token` / `dependency` / `structure` / `compatibility` / `configuration`。

## Risk 与优先级（v1.1）

- `risk_level`：`HIGH`（存在 FAIL 或 SKILL.md > 16KB）/ `MEDIUM`（large token 或外部依赖缺失）/ `LOW`（仅结构性 WARN）。
- `recommendations` 按 `priority` 排序：`P0`（FAIL/超限，必须处理）/ `P1`（口径/依赖，建议处理）/ `P2`（结构优化）。

## JSON Schema v1.1

```json
{
  "skill_id": "",
  "path": "",
  "checked_at": "",
  "tool_version": "1.1.0",
  "result": "WARN",
  "risk_level": "MEDIUM",
  "checks": { "C1": { "status": "", "details": "", "issues": [], "warnings": [] }, "C2": {}, "C3": {}, "C4": {}, "C5": {}, "C6": {} },
  "token_budget": { "estimation_method": "", "estimated_tokens": 0, "context_cost": "", "sk_md_bytes": 0, "sk_md_kb": 0, "context_strategy": "", "default_context_cost": 0 },
  "warnings": [],
  "recommendations": [ { "priority": "P0", "action": "" } ]
}
```

可直接被未来 registry updater / adapter-check / sync.ts 消费。

## 退出码

| 退出码 | 含义 |
|---|---|
| 0 | PASS |
| 1 | WARN |
| 2 | FAIL（或参数错误、目录不存在、非法 --token-mode） |

## 报告

Markdown 报告（`SKILL_CHECK_REPORT.md`）包含：Metadata / Summary（Result + Risk Level）/ C1–C6 / **Risk Assessment** / **Token Estimation** / **Warnings**（原因/影响/缓解措施）/ Token Budget / **Recommendations**（按优先级排序）。

## 测试

```bash
npm test
```

8 个用例：test-valid-skill、test-large-skill、test-fail-missing-manifest（v1 兼容）+ test-token-ascii、test-token-cjk、test-token-auto、test-warning-mitigation、test-json-schema（v1.1）。结果写入 `tests/output/`。

## 技术说明

- Node.js + TypeScript（Node ≥ 22.18 原生运行 TS，无需构建）。
- 依赖仅 `js-yaml`，无框架。
- v1 命令完全兼容：`skill-check <path>` 与 `--json` 行为不变（默认 `--token-mode ascii`）。
