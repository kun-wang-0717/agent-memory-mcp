# Skill Manifest v1 规范

> 版本：v1.0 | 日期：2026-08-06 | 性质：设计规范（只设计，不执行）
> 适用范围：**User Created Skill**。Agent Built-in / Plugin / Project Skill 不适用本规范。

## 1. 目标与范围

Skill Manifest v1 为每个 User Skill 定义统一的机器可读元数据文件 `skill.yaml`，配合标准目录结构，实现：

1. **能力复用**：同一 Skill 可被多个 Agent、多个项目复用。
2. **上下文压缩**：分层加载，禁止默认全量加载。
3. **降低 Token 消耗**：通过 `token_budget` / `context_cost` 显式约束。
4. **跨 Agent 兼容**：通过 `agents.supported` 声明兼容面。
5. **生命周期管理**：通过 `lifecycle` 状态机管理 Draft → Active → Archive。

边界原则：

- Agent Built-in Skill：不管理、不修改、不迁移。
- Plugin Skill：不管理、不修改、不迁移。
- Project Skill：单独管理（见 `project-registry.yaml`），不适用本 Manifest。
- 本规范只约束 User Created Skill。

## 2. Skill 标准目录结构

```
skill-name/
├── SKILL.md          # Agent 执行规则（Level 1）
├── skill.yaml        # 机器可读元数据（Level 0）
├── README.md         # 人工维护说明
├── references/       # 大型知识内容（Level 2）
├── scripts/          # 工具执行代码（Level 3）
└── tests/            # 验证案例
```

### 2.1 文件职责

| 文件/目录 | 职责 | 读取方 | 是否计入上下文 |
|---|---|---|---|
| `skill.yaml` | 机器可读元数据：分类、调用、上下文、依赖、生命周期 | 注册表 / skill-check / 加载器 | 是（Level 0，约 200–400 tokens） |
| `SKILL.md` | Agent 执行规则：Purpose / When to Use / Workflow / Constraints | Agent 模型 | 是（Level 1） |
| `README.md` | 人工维护说明：背景、变更、使用注意 | 人 | 否 |
| `references/` | 大型固定知识，按文件选择性加载 | Agent 模型 | 按需（Level 2） |
| `scripts/` | 可执行工具代码 | 运行时执行 | 否（执行，不读入上下文） |
| `tests/` | 验证案例与预期输出 | skill-check / CI | 否 |

### 2.2 规则

- `SKILL.md` 不得内嵌大型固定知识（超过 Gate 阈值必须移入 `references/`）。
- `references/` 中每个文件视为独立加载单元，不允许“整目录加载”约定。
- `scripts/` 只存放可执行逻辑，不存放长文说明。
- `tests/` 为可选目录：纯 knowledge 型 Skill 允许为空。

## 3. skill.yaml Schema v1

### 3.1 字段总表

```yaml
schema_version: 1.0

# --- 基础信息 ---
name:                 # 必填，小写连字符，与目录名一致
skill_id:             # 必填，usr-<category>-<name>
version:              # 必填，SemVer，如 0.1.0
description:          # 必填，≤500 字符

# --- 来源信息 ---
owner:                # user_created | third_party | adapted
source_type:          # 来源形态：local | git | mcp-doc | template | marketplace
upstream:             # owner != user_created 时必填
  url:
  version:
  license:

# --- 分类 ---
category:             # finance | media | research | engineering | automation | general
type:                 # knowledge | workflow | tool
tier:                 # core | domain | utility

# --- 调用策略 ---
invocation:
  mode:               # always | on_demand | manual
  disable_model_invocation: true|false

# --- 上下文控制 ---
context:
  strategy:           # always_available | load_on_demand | manual_only
  estimated_tokens:   # 整数，全部资产估算 tokens
  context_cost:       # small(<5k) | medium(5k–15k) | large(>15k)
  token_budget:
    total_estimated:       # 整数，= estimated_tokens
    default_context_cost:  # 整数，默认加载路径下进入上下文的 tokens（always=total，其余=0）
    priority:              # high | medium | low

# --- 依赖 ---
dependencies:
  skills: []          # 依赖的 User Skill（skill_id）
  tools: []           # 外部 CLI / 工具
  mcp: []             # MCP Server

# --- Agent 兼容 ---
agents:
  supported: []       # codex | claude | generic
  limitations:        # 兼容限制说明

# --- 生命周期 ---
lifecycle:
  status:             # experimental | active | deprecated | archive_candidate | archived
  created:            # ISO 日期
  updated:            # ISO 日期
  last_reviewed:      # ISO 日期

# --- 重构 ---
refactor:
  status:             # none | planned | in_progress
  actions: []         # 建议动作列表

# --- 质量 ---
quality:
  review_status:      # unreviewed | reviewed
  test_status:        # none | planned | passed | failed
```

### 3.2 字段说明与枚举

#### 基础信息

| 字段 | 类型 | 规则 |
|---|---|---|
| `name` | string | `^[a-z0-9]+(-[a-z0-9]+)*$`，必须等于目录名 |
| `skill_id` | string | `usr-<category>-<name>`，全局唯一 |
| `version` | semver | 首次生成 `0.1.0`；行为变更升 minor，修复升 patch |
| `description` | string | 包含“做什么 + 何时用”，供 Level 0 路由判断 |

#### 来源信息

| 字段 | 枚举/规则 |
|---|---|
| `owner` | `user_created`（自创）/ `third_party`（原样安装）/ `adapted`（第三方改写） |
| `source_type` | `local` / `git` / `mcp-doc` / `template` / `marketplace` |
| `upstream` | `owner != user_created` 时必填；含 url、version、license |

#### 分类

| 字段 | 枚举 | 说明 |
|---|---|---|
| `category` | finance / media / research / engineering / automation / general | 与注册表 category 对齐 |
| `type` | knowledge / workflow / tool | knowledge=知识库；workflow=多步流程；tool=工具封装 |
| `tier` | core / domain / utility | core=高频基础；domain=领域流程；utility=工具。注册表中的“candidate”状态用 `lifecycle.status` 表达，不占用 tier |

#### 调用策略

| 字段 | 枚举 | 含义 |
|---|---|---|
| `invocation.mode` | `always` / `on_demand` / `manual` | always=描述匹配即触发；on_demand=任务相关时触发；manual=仅显式调用 |
| `invocation.disable_model_invocation` | true/false | true=禁止模型自动触发；与 `mode: manual` 配合使用 |

一致性约束：`mode: manual` ⇒ `disable_model_invocation: true`；`disable_model_invocation: true` ⇒ `context.strategy` 不得为 `always_available`。

#### 上下文控制

| 字段 | 枚举/规则 |
|---|---|
| `context.strategy` | `always_available`（高频小技能）/ `load_on_demand`（按需加载）/ `manual_only`（仅显式加载） |
| `context.estimated_tokens` | 整数，由 skill-check 估算 |
| `context.context_cost` | small < 5k；medium 5k–15k；large > 15k |
| `context.token_budget.total_estimated` | = `estimated_tokens` |
| `context.token_budget.default_context_cost` | always_available = total；其余 = 0 |
| `context.token_budget.priority` | high（core）/ medium（domain）/ low（utility） |

#### 依赖

`dependencies.skills` 引用其他 User Skill 的 `skill_id`；`tools` 引用外部 CLI（如 ffmpeg、whisper）；`mcp` 引用 MCP Server（如 FTShare）。引用外部依赖即触发 Quality Gate 的 C6 检查。

#### Agent 兼容

`agents.supported`：`codex`（仅 Codex）、`claude`（仅 Claude Code）、`generic`（通用，等价 codex+claude）。`limitations` 记录不兼容点（如依赖仅 Codex 可用的 MCP）。

#### 生命周期

`lifecycle.status`：`experimental` → `active` → `deprecated` → `archive_candidate` → `archived`。`created`/`updated`/`last_reviewed` 为 ISO 日期（`YYYY-MM-DD`）。Draft/Review 为 create-user-skill 管道的预注册阶段（见 CREATE_USER_SKILL_SPEC.md），不写入本字段。

#### 重构

`refactor.status`：`none` / `planned` / `in_progress`；`refactor.actions` 记录拆分 references、收敛副本等建议步骤（与注册表 `refactor_plan` 对齐）。

#### 质量

`quality.review_status`：`unreviewed` / `reviewed`；`quality.test_status`：`none` / `planned` / `passed` / `failed`。进入 `active` 必须 `reviewed` 且 `test_status != failed`。

## 4. 分层加载规范

### 4.1 层级定义

| 层级 | 内容 | 触发条件 | 默认成本 |
|---|---|---|---|
| Level 0 | `skill.yaml`（metadata only） | 发现 / 路由 / 注册表同步 | ~200–400 tokens |
| Level 1 | `SKILL.md`（执行规则） | 任务命中 description 或显式调用 | 0.5k–4k tokens（受 Gate C5 约束） |
| Level 2 | `references/`（专业知识） | 工作流步骤需要具体主题时，**按文件**加载 | 每文件 ≤ 8k tokens |
| Level 3 | `scripts/`（工具代码） | 工作流需要执行工具时运行 | 0（执行，不读入上下文） |

### 4.2 核心规则

1. **默认只读 Level 0**：Skill 不允许声明“默认全部加载”。
2. **逐级提升**：Level 0 → 1 → 2 → 3 按任务需要逐级加载，允许跳级但不得反向加载。
3. **references 按文件路由**：SKILL.md 中必须写明“哪个步骤读哪个 references 文件”，禁止“读取全部 references”写法。
4. **scripts 不进入上下文**：只执行；`scripts/` 内不允许长文说明（说明放 README 或 references）。
5. **预算护栏**：`context_cost` 为 large（>15k）的 Skill 禁止 `always_available`；`default_context_cost` 计入 Agent 上下文预算。

### 4.3 加载决策表

| 任务特征 | 建议加载 |
|---|---|
| 仅判断“这个 Skill 能做什么” | Level 0 |
| 任务命中触发条件，需要执行流程 | Level 0 + 1 |
| 流程中需要领域知识（如分析框架） | + 指定 references 文件 |
| 流程中需要调用工具（如 ffmpeg） | + 运行 scripts |

## 5. 与现有 Registry 的字段映射

| registry.yaml v1.1 | skill.yaml |
|---|---|
| `name` | `name` |
| `skill_id` | `skill_id` |
| `category` | `category` |
| `skill_type` | `type` |
| `tier` | `tier` |
| `invocation`（当前） | `invocation.mode` |
| `recommended_invocation` | `invocation.mode` + `disable_model_invocation` |
| `context_strategy` | `context.strategy` |
| `estimated_tokens` | `context.estimated_tokens` / `token_budget.total_estimated` |
| `dependencies` | `dependencies.*` |
| `agent_compatibility` | `agents.supported` |
| `risk_level` | `context.context_cost` + `quality` |
| `migration_status` | `refactor.status`（keep→none；refactor/split→planned/in_progress；archive→deprecated/archive_candidate） |
| `upstream` | `owner` + `upstream` |
| `lifecycle` | `lifecycle` |
| `refactor_plan` | `refactor.actions` |

## 6. 校验规则摘要

字段完整性、枚举合法性、目录结构、Token 风险、SKILL.md 体量、外部依赖的完整检查规则见 [SKILL_QUALITY_GATE.md](./SKILL_QUALITY_GATE.md)。

## 7. 示例 skill.yaml

```yaml
schema_version: 1.0
name: futures-analysis
skill_id: usr-finance-futures-analysis
version: 0.2.0
description: 期货市场日度分析：扫描板块、识别高机会品种并输出交易计划。
owner: user_created
source_type: local
upstream: {}
category: finance
type: workflow
tier: domain
invocation:
  mode: manual
  disable_model_invocation: true
context:
  strategy: manual_only
  estimated_tokens: 16920
  context_cost: large
  token_budget:
    total_estimated: 16920
    default_context_cost: 0
    priority: medium
dependencies:
  skills: [usr-finance-ftshare-usage, usr-finance-data-validation]
  tools: [python]
  mcp: [FTShare]
agents:
  supported: [codex]
  limitations: 依赖 FTShare MCP，仅 Codex 环境可用
lifecycle:
  status: active
  created: 2026-08-06
  updated: 2026-08-06
  last_reviewed: 2026-08-06
refactor:
  status: planned
  actions:
    - 盘前/盘中/盘后细则下沉 references
    - SKILL.md 只保留编排骨架
quality:
  review_status: reviewed
  test_status: passed
```
