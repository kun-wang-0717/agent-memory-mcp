# DEPENDENCY_MIGRATION_PLAN（Dependencies Schema v1 正式化）

> 日期：2026-08-06 | 状态：Plan（registry 记录保持兼容，不批量迁移）

## 1. 目标

将 registry.yaml 的 v1.1 扁平 dependencies 数组升级为结构化依赖（`dependencies-schema-v1.yaml`）。

结构化定义存放于 `dependencies-registry.yaml`（sidecar），registry.yaml 旧字段保留（兼容 registry-schema v1.2 与 baseline-guard）。

## 2. 当前 18 Skill 依赖分析

| skill_id | 当前扁平数组 | 结构化分类 | 迁移类型 |
| --- | --- | --- | --- |
| usr-fin-data-validation | `[]` | 空 | 自动 |
| usr-fin-report-writing | `[financial-data-validation]` | skills=1（quality_gate） | 自动 |
| usr-fin-futures-market-analysis | `[FTShare MCP, ftshare-mcp-tool-usage, financial-data-validation, financial-report-writing, Python]` | skills=3, tools=1, mcp=1 | 自动 |
| usr-fin-hot-commodity-hunter | `[FTShare MCP, financial-data-validation, financial-report-writing]` | skills=2, mcp=1 | 自动 |
| usr-fin-commodity-panorama | `[FTShare MCP（交易所持仓排名）]` | mcp=1 | 自动 |
| usr-fin-etf-analyst | `[FTShare MCP, financial-data-validation, financial-report-writing]` | skills=2, mcp=1 | 自动 |
| usr-fin-macro-interpretation | `[ftshare-mcp-tool-usage, financial-report-writing, financial-data-validation]` | skills=3 | 自动 |
| usr-fin-ftshare-usage | `[FTShare MCP 服务]` | mcp=1 | 自动 |
| usr-fin-ict-analysis | `[FTShare K线数据, Python, LuxAlgo ICT 算法]` | mcp=1, tools=1, external=1 | 自动 |
| usr-fin-trading-coach | `[Python (pandas), 券商 CSV]` | tools=1, external=1 | 自动 |
| usr-media-subtitle-processor | `[Whisper, jieba, pypinyin, ffmpeg]` | tools=4 | 自动 |
| usr-media-final-video-checker | `[smart-subtitle-processor 产物, jieba/pypinyin, ffmpeg, Python]` | skills=1, tools=3 | 自动 |
| usr-research-crop-weather | `[天气数据源, 产区/农时知识]` | external=2 | 自动 |
| usr-research-elnino | `[气候数据源, 商品联动知识]` | external=2 | 自动 |
| usr-automation-agent-browser | `[inference.sh 后端, Bash]` | tools=1, external=1 | 自动 |
| usr-general-summarize | `[外部转写/抓取工具]` | external=1 | 自动 |
| usr-general-find-skills | `[]` | 空 | 自动 |
| usr-general-self-improvement | `[]` | 空 | 自动 |

## 3. 自动迁移项（15）

以下 Skill 的分类无歧义，可自动转换：

- 空依赖 3 个：usr-fin-data-validation、usr-general-find-skills、usr-general-self-improvement
- 单/纯 Skill 依赖：usr-fin-report-writing、usr-fin-macro-interpretation
- 纯 MCP：usr-fin-ftshare-usage、usr-fin-commodity-panorama
- Skill+MCP：usr-fin-etf-analyst、usr-fin-hot-commodity-hunter
- 混合：usr-fin-futures-market-analysis、usr-fin-ict-analysis、usr-fin-trading-coach
- 纯工具：usr-media-subtitle-processor
- 工具+Skill：usr-media-final-video-checker
- 外部依赖：usr-research-crop-weather、usr-research-elnino、usr-automation-agent-browser、usr-general-summarize

## 4. 需要人工确认项（3）

| skill_id | 确认点 |
| --- | --- |
| usr-fin-futures-market-analysis | `FTShare MCP` 同时存在于 tools 与 mcp 的历史歧义；确认 mcp 为准、tools 移除 |
| usr-media-final-video-checker | `smart-subtitle-processor 产物` 归类为 skill 依赖（artifact_input），需确认 required=true + failure_policy=block |
| usr-automation-agent-browser | `Bash (allowed-tools: infsh)` 中 infsh 为外部后端还是本地工具，需确认 |

## 5. 风险

- **低**：结构化转换本身不改变语义；dependencies-validator D1-D4 可拦截结构错误。
- **中**：registry 旧字段与 sidecar 可能漂移 → 每次 registry 变更后需重跑 dependencies-validator（D5 联动 workflow-registry）。
- **中**：baseline-guard 将 `dependencies` 列为 BLOCKED 人工字段 → 真实 registry 迁移必须冻结新 baseline 后才能落地。
- **高（如果直接改 registry）**：registry-schema v1.2 的 dependencies 结构为 `{skills,tools,mcp:[string]}`，与新格式（含 external + gate）不兼容 → 禁止直接改 registry，等 schema v1.3。

## 6. 迁移顺序（建议）

1. **Batch A（LOW，15 个）**：空依赖与纯分类项，先落地 sidecar 并让 dependencies-validator PASS。
2. **Batch B（MEDIUM，3 个）**：人工确认上述 3 项后落地。
3. **Registry 落地（另行批准）**：registry-schema v1.3 + baseline v2.2 冻结后，走 registry-updater plan → review → apply。

## 7. 本任务范围

- ✅ 已落地：dependencies-schema-v1.yaml、dependencies-registry.yaml、dependencies-validator（D1-D5）
- ✅ 已生成：dependencies-normalization-report.md / dependencies-normalized.json（上阶段）
- ❌ 不改 registry.yaml / 不冻结新 baseline
