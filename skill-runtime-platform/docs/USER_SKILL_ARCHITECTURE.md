# Agent User Skill Architecture v1

> 状态：设计稿（设计与登记阶段，未执行任何迁移）| 日期：2026-08-06

## 1. User Skill 管理原则

1. **Agent 官方内置 Skill 不修改、不迁移、不覆盖**（`~/.codex/skills/.system/*`、Claude 系统技能）。
2. **Agent 插件 Skill 不修改、不迁移、不覆盖**（`~/.codex/plugins/cache/*` 与已启用插件）。
3. **只管理用户创建的 Skill**：登记、分类、设计迁移方案，但不执行。
4. **项目专用 Skill 与全局用户 Skill 分离**：项目技能只进项目登记，不进入全局注册表。
5. **登记先行**：Registry 是唯一事实来源（source of truth），迁移动作必须由后续 sync 工具按注册表执行，且需显式批准。

## 2. Agent Skill 与 User Skill 边界

| 类别 | 位置 | 处理 | 状态 |
|---|---|---|---|
| A. Agent Built-in | ~/.codex/skills/.system、~/.claude 系统目录 | 只记录，不纳入 Registry | external |
| A. 插件 Skill | ~/.codex/plugins/cache/**（含未启用的 figma/hyperframes） | 只记录，不纳入 Registry | external |
| B. User Global | ~/.codex/skills/**（非 .system）、~/.agents/skills、~/.claude/skills | 人工判断后纳入 Registry | managed |
| C. Project | 项目内 .agents/skills、.claude/skills | 单独项目登记 | project |

判断原则：技能内容由官方随产品发布 → Built-in；由用户创建/安装/维护 → User；绑定具体项目目录/工作流 → Project。
**边界特例**：`ftshare-mcp-tool-usage` 位于用户目录，虽包装官方 MCP，但为用户维护的使用指南，判为 User；`review-agent`/`skill-creator`/`skill-installer` 位于 `.system`，判为 Built-in。

## 3. Global Skill 与 Project Skill 边界

- **Global**：跨项目可复用、与具体项目无关（金融规范、字幕流水线、天气监控等）。
- **Project**：绑定特定项目/内容形态（如 chinese-lesson 视频项目中的编排流水线）。
- **过渡判断**：同一技能若同时服务多个项目 → 提升为 Global；若仅服务单一项目 → 留在 Project 登记。
- 当前 Global 18 个、Project 18 个；`engineering` 分类暂无技能（保留为占位）。

## 4. 分类体系

### 4.1 三分类总览

| 分类 | 数量（身份） | 去向 |
|---|---|---|
| A. Agent Built-in（external） | 34 | 仅记录（详见附录 A） |
| B. User Global | 18 | user-skill registry.yaml |
| C. Project | 18 | 项目单独登记（详见附录 C） |

> 物理目录 75 个，去重后身份 70 个：`claude` 与 `agents` 各有同一组 5 个技能的副本；`chrome/latest` 为 junction 别名。

### 4.2 目录设计（目标结构，仅设计不创建迁移文件）

```
~/Projects/user-skills/
├── registry.yaml        # 本注册表（v1）
├── skills/              # 迁移后的规范技能库（按分类）
│   ├── finance/         #   usr-fin-*
│   ├── research/        #   usr-research-*
│   ├── media/           #   usr-media-*
│   ├── engineering/     #   （预留）
│   └── automation/      #   usr-automation-*
├── templates/           # 新技能模板
├── scripts/             # 同步/校验脚本（含未来 sync.ts）
└── archive/             # 停用/实验技能归档
```

## 5. 调用策略

### 5.1 context_strategy 分配

| 策略 | 数量 | 技能 | 适用 |
|---|---|---|---|
| always_available | 5 | financial-data-validation, financial-report-writing, summarize, find-skills, self-improvement | 小型、高频、通用 |
| load_on_demand | 6 | ftshare-mcp-tool-usage, ict-analysis, crop-weather-monitor, elnino-monitor, smart-subtitle-processor, futures-hot-commodity-hunter | 专业知识、中型流程 |
| manual_only | 7 | futures-market-analysis, commodity-long-short-panorama, etf-trading-analyst, macro-data-interpretation, final-video-checker, agent-browser, trading-coach | 高风险、重型、消耗大 |

### 5.2 recommended_invocation 要点

- **auto**：规范类（validation/writing）、轻量工具（summarize/find-skills/self-improvement）、数据层指南（ftshare-mcp-tool-usage）、监控类（crop/elnino）、字幕处理（smart-subtitle-processor）。
- **manual**：重型分析引擎（futures-market-analysis、etf-trading-analyst、commodity-long-short-panorama、macro-data-interpretation）、终检渲染（final-video-checker）、外部服务/权限型（agent-browser）。
- **disabled**：v1 暂无；迁移阶段对 claude 侧重复副本建议禁用自动调用（保留单一规范副本）。

## 6. 重点分析

### 6.1 金融研究 Skill 依赖图（Finance Dependency Graph）

```mermaid
graph TD
    MCP[FTShare MCP 数据层] --> USAGE[ftshare-mcp-tool-usage]
    CSV[券商 CSV / 交易记录] --> COACH[trading-coach]
    USAGE --> ETF[etf-trading-analyst]
    USAGE --> FMA[futures-market-analysis]
    USAGE --> HUNTER[futures-hot-commodity-hunter]
    USAGE --> PANO[commodity-long-short-panorama]
    USAGE --> MACRO[macro-data-interpretation]
    USAGE --> ICT[ict-analysis]
    VAL[financial-data-validation] --> WRITE[financial-report-writing]
    VAL --> ETF
    VAL --> FMA
    VAL --> HUNTER
    VAL --> MACRO
    WRITE --> ETF
    WRITE --> FMA
    WRITE --> HUNTER
    WRITE --> MACRO
    ICT -. K线输入 .-> FMA
    MACRO -. 显式组合 .-> USAGE
```

**依赖分析结论**：
- 三层结构：数据层（FTShare MCP / 券商 CSV）→ 分析层（7 个分析技能）→ 规范层（validation/writing）。
- 规范层是稳定核心，应始终可用；数据层是单点依赖，跨 Agent 时受限（FTShare MCP 目前仅 Codex 环境）。
- 重叠：futures-hot-commodity-hunter 与 futures-market-analysis 共享品种扫描逻辑；macro-data-interpretation 是标准组合范例。
**拆分判断**：ict-analysis（105 KB 固定算法知识）→ split references；futures-market-analysis（16.9k tokens）→ 可将 15 分钟分析细则下沉 references；其余保持。
**自动调用判断**：规范层 auto；重型分析引擎（futures-market-analysis、etf-trading-analyst、commodity-long-short-panorama、macro-data-interpretation）建议 manual；监控类（crop/elnino）auto。
**跨 Agent 判断**：规范层（validation/writing）无硬依赖，可 generic；分析层依赖 FTShare MCP → 仅 codex；trading-coach 依赖券商 CSV → generic。

### 6.2 视频生产 Skill（Project）三分类判断

| 判断 | 技能 | 依据 |
|---|---|---|
| 全局能力（框架/工具层） | hyperframes, hyperframes-cli, hyperframes-core, hyperframes-media, gsap, hyperframes-animation, hyperframes-creative, hyperframes-registry, remotion-to-hyperframes | 与具体项目无关，可跨视频项目复用；部分已打包进 hyperframes 插件 |
| 项目能力（流水线/编排层） | embedded-captions, faceless-explainer, general-video, graphic-overlays, motion-graphics, music-to-video, pr-to-video, product-launch-video, slideshow, website-to-video | 面向特定内容形态/编排流程，绑定 chinese-lesson 视频项目语境 |
| 临时实验 | 整个 work/chinese-lesson/.agents/skills（2026-06-24 开发工作区） | 位于 work/ 中间产物目录；3 个技能已进插件包，其余未打包，先视为实验/源仓库 |

**结论**：v1 全部按 Project 登记，不进入全局注册表；全局化与否留待迁移阶段按实际使用频率决策。

### 6.3 通用能力 Skill（Core User Skill 候选）

| 技能 | 判定 | 理由 |
|---|---|---|
| financial-data-validation | ✅ Core（always_available） | 金融规范层核心，被多数技能依赖 |
| financial-report-writing | ✅ Core（always_available） | 写作规范核心；若上下文紧张可降级 on_demand |
| summarize | ✅ Core（always_available） | 轻量高频通用工具 |
| self-improvement | ✅ Core（always_available） | 轻量元认知，跨 Agent 适用 |
| find-skills | ⚠️ 候选（与内置 skill-installer 重叠） | 建议收敛去重后再定 |
| ftshare-mcp-tool-usage | ✅ 领域 Core（load_on_demand） | 金融数据层指南 |
| review-agent / skill-creator / skill-installer | ❌ Built-in（不纳入） | 位于 ~/.codex/skills/.system，官方托管 |
| data-check | ❓ 未发现 | 机器上不存在该技能，v1 不登记；如需要可加入未来需求清单 |

## 7. 上下文优化分析

### 7.1 SKILL.md 体量检查（User Skills）

用户技能中 SKILL.md 均小于 18 KB（最大 futures-hot-commodity-hunter 17.5 KB），无单文件过大问题；
总上下文占用集中于目录内 references/scripts：最大为 etf-trading-analyst（21.8k tokens）、futures-market-analysis（16.9k tokens）。
### 7.2 拆分 references 建议

- ict-analysis：算法细则进一步下沉 references（已有 references/scripts）。
- futures-market-analysis：15 分钟技术分析细则可下沉。
- etf-trading-analyst：prompts/examples 已分离，保持。
### 7.3 默认加载内容控制

- always_available 合计约 21k tokens（validation 5.2k + writing 13.4k + 三个轻量技能 2.4k）；
- 若上下文预算紧张，优先将 financial-report-writing 降为 load_on_demand；
- 重型引擎一律 manual_only，避免默认加载。

## 8. 后续 sync.ts 设计建议

1. **数据源**：读取 `~/Projects/user-skills/registry.yaml` 为唯一事实来源。
2. **目标映射**：按 agent_compatibility 将技能同步到 ~/.codex/skills、~/.claude/skills、~/.agents/skills（或 junction 链接）。
3. **差异引擎**：对比注册表与目标目录（名称、版本、hash），生成 add/update/remove/ignore 四类动作。
4. **dry-run 默认**：默认只输出计划；`--apply` 才执行，且须用户确认。
5. **保护规则**：跳过 Built-in（.system、插件缓存、官方路径）；不触碰任何插件配置。
6. **重复收敛**：对 claude/agents 双副本输出 dedupe 建议（单一规范副本 + 链接）。
7. **Project 隔离**：项目技能仅登记于项目级 registry，sync.ts 不把它们装进全局目录。
8. **归档**：migration_status=archive 的技能移动到 archive/ 而非删除。
9. **校验**：执行前后计算每个技能目录 hash，输出变更清单；失败回滚（还原链接/副本）。

## 附录 A：Agent Built-in（external，仅记录，34 个）

- **codex_system**（6）：imagegen, openai-docs, plugin-creator, review-agent, skill-creator, skill-installer
- **plugin_figma**（12）：figma-code-connect, figma-create-new-file, figma-design-to-code, figma-generate-design, figma-generate-diagram, figma-generate-library, figma-implement-motion, figma-swiftui, figma-use, figma-use-figjam, figma-use-motion, figma-use-slides
- **plugin_hyperframes**（5）：gsap, hyperframes, hyperframes-cli, hyperframes-registry, website-to-hyperframes
- **plugin_remotion**（1）：remotion-best-practices
- **plugin_browser**（1）：control-in-app-browser
- **plugin_chrome**（1）：control-chrome
- **plugin_computer_use**（1）：computer-use
- **plugin_visualize**（1）：visualize
- **plugin_documents**（1）：documents
- **plugin_pdf**（1）：pdf
- **plugin_presentations**（1）：Presentations
- **plugin_spreadsheets**（2）：Spreadsheets, excel-live-control
- **plugin_template_creator**（1）：template-creator

## 附录 C：Project Skills（18 个，项目单独登记）

embedded-captions, faceless-explainer, general-video, graphic-overlays, hyperframes, hyperframes-animation, hyperframes-cli, hyperframes-core, hyperframes-creative, hyperframes-media, hyperframes-registry, motion-graphics, music-to-video, pr-to-video, product-launch-video, remotion-to-hyperframes, slideshow, website-to-video

---

相关文件：[registry.yaml](./registry.yaml)、[MIGRATION_PLAN.md](./MIGRATION_PLAN.md)。