# Agent Adapter Specification v1

> 版本：v1.0 | 日期：2026-08-06 | 性质：设计规范（只设计，不实现、不执行同步）

## 1. 目标与原则

建立与具体 Agent 解耦的 User Skill 基础设施：Skill 在 `registry.yaml` + `skill.yaml` 中单一登记，Agent 差异由 Adapter 层吸收。

原则：

1. Agent Built-in Skill：不管理、不修改、不迁移。
2. Plugin Skill：不管理、不修改、不迁移。
3. Project Skill：使用 `project-registry.yaml` 独立管理，不进入 Adapter 管线。
4. Adapter 只负责 User Skill 到 Agent Runtime 的适配。
5. 当前阶段只设计规范，不执行同步。

## 2. Adapter 职责边界

### 2.1 Adapter 负责

| 职责 | 说明 |
|---|---|
| Skill 目录映射 | 把 `~/Projects/user-skills/skills/<category>/<name>/` 映射到各 Agent 的 skill_root |
| Agent 能力检测 | 探测 Agent 运行时版本与能力（frontmatter 字段、MCP、目录约定），更新能力矩阵 |
| 字段兼容转换 | 把 `skill.yaml` 字段翻译为 Agent 原生格式（如 frontmatter），不改变语义 |
| Invocation 策略适配 | 把 `invocation.mode` / `disable_model_invocation` 适配到 Agent 支持机制，不支持时降级 |
| 部署目标描述 | 输出目标 Agent Skill Package（文件清单、动作、兼容性结论） |

### 2.2 Adapter 不负责

- Skill 内容修改（SKILL.md / references / scripts 的正文一律只读、原样复制）。
- Skill 创建（属于 create-user-skill）。
- Skill 质量审核（属于 skill-check / Quality Gate）。
- Skill 版本管理（属于 registry / skill.yaml 的 lifecycle）。
- Agent 本身配置修改（config.toml、~/.claude.json 等一律不碰）。
- 业务决策（某个 Skill 是否启用由 `skill-agent-map.yaml` 决定，Adapter 只执行转换）。

## 3. Adapter 数据模型（adapter.yaml）

每个 Agent 一份：`adapters/codex.yaml`、`claude.yaml`、`qoder.yaml`、`kun.yaml`、`generic.yaml`。

```yaml
adapter_schema_version: 1.0

agent:
  name: <agent_name>            # codex | claude | qoder | kun | generic
  version: "0.1"                # Adapter 版本（非 Agent 版本）

skill_runtime:
  skill_root: <agent 全局技能目录>   # 如 ~/.codex/skills
  additional_roots: []          # 如 ~/.agents/skills、项目级 .claude/skills
  skill_format: <SKILL.md + frontmatter 等>
  supported_files: [SKILL.md, README.md, references, scripts, tests]

metadata_support:
  skill.yaml: <native | adapter_only | unsupported>
  SKILL.md:   <native | adapter_only | unsupported>
  README.md:  <native | ignored | adapter_only>

invocation_support:
  automatic:  <supported | partial | unsupported | unknown>
  manual:     <supported | partial | unsupported | unknown>
  disabled:   <supported | partial | unsupported | unknown>

context_support:
  metadata_only:        <supported | partial | unsupported | unknown>
  progressive_loading:  <supported | partial | unsupported | unknown>
  full_loading:         <supported | partial | unsupported | unknown>

limitations:
  - <该 Agent 不支持或未验证的能力>
```

### 3.1 枚举语义

| 状态 | 含义 |
|---|---|
| `supported` | 已验证支持 |
| `partial` | 部分支持或需降级 |
| `unsupported` | 确定不支持 |
| `unknown` | 未验证，禁止推测（等待 adapter-check 探测） |

### 3.2 各 Agent 参考值（基于本机证据，见能力矩阵）

| Agent | skill_root | skill.yaml | SKILL.md | disable-model-invocation | MCP |
|---|---|---|---|---|---|
| codex | ~/.codex/skills（+ ~/.agents/skills） | adapter_only | native | unknown | supported（FTShare 已配置） |
| claude | ~/.claude/skills（+ 项目级） | adapter_only | native | unknown | partial（通用能力，FTShare 未验证） |
| qoder | 未知 | unknown | unknown | unknown | unknown |
| kun | 未知 | unknown | unknown | unknown | unknown |
| generic | ~/.agents/skills（约定） | adapter_only | supported（约定） | unknown | unknown |

## 4. Agent Adapter 目录结构（设计）

```
~/Projects/user-skills/
├── registry.yaml              # User Skill Registry v1.1
├── project-registry.yaml      # Project Skill 独立登记
├── adapters/                  # 每个 Agent 一个 Adapter（本阶段不创建实例文件）
│   ├── codex.yaml
│   ├── claude.yaml
│   ├── qoder.yaml
│   ├── kun.yaml
│   └── generic.yaml
├── mappings/                  # Skill ↔ Agent 映射（本阶段不创建实例文件）
│   └── skill-agent-map.yaml
└── docs/
    └── AGENT_ADAPTER_SPEC_v1.md
```

当前仅落盘模板：`adapter-template.yaml`、`skill-agent-map-template.yaml`。**不创建**实际的 adapter/mapping 实例文件（无真实数据前不生成）。

## 5. Skill ↔ Agent 映射（skill-agent-map.yaml）

Registry Skill 如何映射到 Agent：显式声明每个 `skill_id` 在各 Agent 上的启用状态、部署模式与前置要求。

```yaml
schema_version: 1.0
defaults:
  enabled: false                # 默认不启用，须显式声明
  deployment_mode: link         # copy | link | native | unavailable
skills:
  - skill_id: usr-finance-futures-market-analysis
    agents:
      codex:
        enabled: true
        deployment_mode: copy
        reason: requires FTShare MCP（Codex 已配置）
        requirements:
          mcp: [FTShare]
          tools: [python]
      claude:
        enabled: false
        deployment_mode: unavailable
        reason: FTShare MCP 未在 Claude 环境配置
        requirements: []
```

字段：

| 字段 | 规则 |
|---|---|
| `enabled` | 是否部署到该 Agent |
| `deployment_mode` | `copy`（复制）/ `link`（链接，本阶段禁止创建软链接，仅作为未来选项）/ `native`（Agent 原生安装）/ `unavailable`（不部署） |
| `reason` | 决策原因 |
| `requirements` | mcp / tools / skills 前置条件，供 adapter-check 校验 |

一致性约束：`enabled: true` 时，`skill.yaml` 的 `agents.supported` 必须包含该 Agent；`deployment_mode: unavailable` 必须 `enabled: false`。

## 6. 兼容性转换规则

### 6.1 字段转换

| skill.yaml 字段 | 转换目标 | 规则 |
|---|---|---|
| `name` / `description` | Agent frontmatter | 语义不变，直接映射 |
| `category` / `type` / `tier` | （不进 Agent） | 仅供 registry / 路由使用 |
| `invocation.disable_model_invocation` | Agent frontmatter（若支持） | 不支持则降级，见 6.3 |
| `context.strategy` | 部署包 context 声明 | 不写进 Agent 文件，由 sync 打包层控制加载 |
| `dependencies.*` | 校验输入 | 只校验，不写入 Agent 文件 |

### 6.2 元数据降级

| Agent 能力 | 降级方案 | 兼容性结论 |
|---|---|---|
| 不支持 `skill.yaml` | 提取 name/description/invocation 关键字段注入 SKILL.md frontmatter | PARTIAL |
| 不支持 `README.md` | 不部署 README（或随包携带但不注册） | PARTIAL |
| 不支持 `references/` | 知识合并入 SKILL.md（若超 Gate 阈值则拒绝部署） | UNSUPPORTED |
| 不支持 `scripts/` | 仅部署知识/流程部分；工具型 Skill 置为 unavailable | UNSUPPORTED |

### 6.3 Invocation 策略适配

| skill.yaml `mode` | Agent 支持 disable-model-invocation | Agent 不支持 |
|---|---|---|
| `always` | 不设禁用字段 | description 使用强触发措辞 |
| `on_demand` | 不设禁用字段 | description 使用条件触发措辞 |
| `manual` | `disable_model_invocation: true` | description 改为“仅显式请求时使用”，标记 PARTIAL |

## 7. 分层加载适配

| Manifest 层级 | Adapter 输出 | 说明 |
|---|---|---|
| Level 0（skill.yaml） | 转换为 Agent 可读的 metadata 子集 | 由 adapter-check 保证字段兼容 |
| Level 1（SKILL.md） | 原样进入包 | 不改内容 |
| Level 2（references/） | 按文件列出加载索引 | 由 SKILL.md 指明按需加载路径 |
| Level 3（scripts/） | 原样进入包 | 仅执行，不读入上下文 |

禁止默认加载所有 Skill：任何 Agent 包的默认加载集由 `context.strategy` 决定，Adapter 不改变该语义。

## 8. 未来 sync.ts 输入输出接口（只定义接口，不实现）

### 8.1 输入

| 输入 | 来源 | 用途 |
|---|---|---|
| `registry.yaml` | User Skill Registry v1.1 | 枚举需处理的 User Skill |
| `skill.yaml`（每个 Skill） | Skill Manifest v1 | 元数据、调用策略、上下文、依赖 |
| `adapter.yaml`（每个 Agent） | 本规范 §3 | 目录映射与能力描述 |
| `skill-agent-map.yaml` | 本规范 §5 | 启用状态与部署模式 |

### 8.2 输出

Target Agent Skill Package：每个 (skill, agent) 一个包，含文件清单、动作、调用/上下文适配结果与兼容性结论。

```ts
type Compatibility = "SUPPORTED" | "PARTIAL" | "UNSUPPORTED" | "UNKNOWN";

interface PackageFile {
  relativePath: string;                 // 包内路径，如 SKILL.md
  action: "copy" | "transform" | "skip"; // copy=原样；transform=字段转换
  sourcePath?: string;                  // 源 Skill 路径
  content?: string;                     // transform 后的内容
}

interface AgentSkillPackage {
  agent: string;                        // codex | claude | qoder | kun | generic
  skill_id: string;
  files: PackageFile[];
  invocation: { mode: "always" | "on_demand" | "manual"; disable_model_invocation?: boolean };
  context: { strategy: "always_available" | "load_on_demand" | "manual_only"; default_level: 0 | 1 | 2 | 3 };
  compatibility: Compatibility;
  warnings: string[];
}

// 输入
interface AdapterInput {
  registry: RegistryData;
  skills: SkillManifest[];
  adapters: AdapterConfig[];
  maps: SkillAgentMap;
}

declare function buildPackages(input: AdapterInput): AgentSkillPackage[];
declare function adapterCheck(skill: SkillManifest, adapter: AdapterConfig): AdapterCheckResult;
```

### 8.3 职责边界

- sync.ts 只做“输入 + Adapter 规则 → 目标包”的纯转换，**不承担业务逻辑**（是否启用由 map 决定，质量由 Quality Gate 决定）。
- sync.ts 不修改源 Skill、不修改 Agent 配置、不创建软链接、不安装插件。

## 9. 与既有规范的一致性

| 规范 | 对齐点 |
|---|---|
| Registry v1.1 | `agents.compatibility` ↔ `agents.supported` ↔ adapter agent；tier/lifecycle 只读引用 |
| Skill Manifest v1 | `skill.yaml` 是 Adapter 唯一元数据输入 |
| create-user-skill | 新 Skill 默认 manual_only/禁用自动调用，Adapter 不做“放开”决策 |
| Quality Gate | C6 外部依赖校验结果作为 adapter-check 的输入 |
| project-registry | Project Skill 不进入 Adapter 管线 |

## 10. 禁止事项

- 把 Agent-specific Skill 混入 User Skill Registry（适配差异只存在于 adapters/mappings，不写回 registry）。
- 自动修改 Agent 环境（配置、插件、安装）。
- 默认加载所有 Skill。
- 本阶段创建软链接、执行同步、编写 sync.ts。
