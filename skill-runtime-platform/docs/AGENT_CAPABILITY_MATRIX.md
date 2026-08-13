# Agent Capability Matrix v1

> 版本：v1.0 | 日期：2026-08-06 | 状态：基于本机证据；UNKNOWN 项等待 adapter-check 探测，禁止推测。

## 1. 状态定义

| 状态 | 含义 |
|---|---|
| SUPPORTED | 已有本机证据确认支持 |
| PARTIAL | 部分支持，或需经 Adapter 降级 |
| UNKNOWN | 未验证（无本地证据），不推测 |
| UNSUPPORTED | 确定不支持（如 skill.yaml 非 Agent 原生格式） |

## 2. 证据来源（2026-08-06）

- Codex：`~/.codex/skills`（含 `.system` 6 个技能，frontmatter 仅 name/description/metadata）、`config.toml`（FTShare 等 MCP 配置、插件清单）、`~/.agents/skills`。
- Claude Code：CLI v2.1.70；`~/.claude/skills` 5 个技能（frontmatter 含 name/description/allowed-tools/homepage/metadata）。
- 插件缓存：`~/.codex/plugins/cache`（figma 等外部技能包含 `disable-model-invocation` 字段，但属于第三方包，不作为 Codex/Claude 原生能力的证据）。
- Qoder / Kun Agent：本机未安装，无证据。

## 3. 能力矩阵

| 能力 | Codex | Claude Code | Qoder | Kun Agent | Generic | 备注 |
|---|---|---|---|---|---|---|
| Skill 目录 | SUPPORTED | SUPPORTED | UNKNOWN | UNKNOWN | SUPPORTED | Codex：~/.codex/skills + ~/.agents/skills；Claude：~/.claude/skills；Generic：~/.agents/skills 约定 |
| SKILL.md 读取 | SUPPORTED | SUPPORTED | UNKNOWN | UNKNOWN | SUPPORTED | 两 Agent 均已观察到实际技能目录 |
| skill.yaml 读取（原生） | UNSUPPORTED | UNSUPPORTED | UNKNOWN | UNKNOWN | UNSUPPORTED | 非 Agent 原生格式，一律经 Adapter 转换 |
| metadata 读取（frontmatter） | SUPPORTED | PARTIAL | UNKNOWN | UNKNOWN | PARTIAL | Codex：name/description/metadata；Claude：name/description/allowed-tools，homepage/metadata 解析未验证 |
| disable_model_invocation | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | 本机官方技能未见该字段；仅外部插件副本出现，不作为证据 |
| manual invocation | SUPPORTED | SUPPORTED | UNKNOWN | UNKNOWN | PARTIAL | 显式用户请求均可用 |
| references 加载 | SUPPORTED | SUPPORTED | UNKNOWN | UNKNOWN | SUPPORTED | 两 Agent 的用户技能均使用 references 目录 |
| scripts 执行 | SUPPORTED | SUPPORTED | UNKNOWN | UNKNOWN | PARTIAL | Codex/Claude 均有 Shell 执行能力 |
| MCP 依赖 | SUPPORTED | PARTIAL | UNKNOWN | UNKNOWN | UNKNOWN | Codex：FTShare 已配置；Claude：通用 MCP 能力，FTShare 未验证 |
| tool 调用 | SUPPORTED | SUPPORTED | UNKNOWN | UNKNOWN | PARTIAL | 工具/函数调用 |
| project skill 支持 | PARTIAL | PARTIAL | UNKNOWN | UNKNOWN | SUPPORTED | Codex：项目内 .agents/skills 目录存在但当前会话未自动加载；Claude：官方约定项目级 skills，本机无实例；Generic：project-registry 约定 |

## 4. 关键结论

1. **skill.yaml 无 Agent 原生支持**：必须由 Adapter 转换为 SKILL.md frontmatter（metadata_support = adapter_only），这是 Adapter 的核心转换职责。
2. **disable_model_invocation 全部为 UNKNOWN**：现有设计默认 `manual` 的 Skill 在部署时需 Adapter 降级（description 措辞控制触发面）并标记 PARTIAL，直到探测确认。
3. **Qoder / Kun 无本地证据**：全部 UNKNOWN；adapter.yaml 以 unknown 占位，接入时先跑 adapter-check 探测。
4. **MCP 是跨 Agent 的主要门槛**：FTShare 依赖使多数金融技能仅 Codex 可部署（见 skill-agent-map 示例）。
5. **Generic 是中性基线**：SKILL.md/references 按文件约定支持；frontmatter、shell、MCP 均依赖宿主，标记 PARTIAL/UNKNOWN。

## 5. 更新机制

矩阵数据由 `adapters/*.yaml` 承载，adapter-check 在探测到新证据后更新对应行（UNKNOWN → SUPPORTED/PARTIAL/UNSUPPORTED），并同步刷新本表。
