# DEPENDENCIES_SCHEMA_REPORT（Skill Runtime Platform Completion v1 · Phase 3）

> 日期：2026-08-06 | 状态：✅ Dependencies Schema v1 设计 + 只读分析完成（registry 未修改）

## 1. 背景与目标

Registry v1.2 的 `dependencies` 仍为 v1.1 扁平混合数组（如 `["FTShare MCP", "financial-data-validation", "Python"]`），
无法区分 Skill / MCP / 工具 / 外部数据依赖，阻碍运行时解析与 Workflow 编排。

本阶段目标：

1. 设计 Dependencies Schema v1（4 类结构化格式）
2. 实现 `tools/dependencies-normalizer`（旧数组 → 新对象，只读）
3. 对 18 个 Skill 完成分类分析，输出风险与推荐迁移顺序
4. **不修改任何 registry 记录**

## 2. Schema v1 设计

详见 `dependencies-schema-v1.md`。核心格式：

```yaml
dependencies:
  skills: []        # User Skill 依赖（含技能产物）
  tools: []         # 本地工具 / 运行时 / 库
  mcp: []           # MCP 服务（FTShare 等）
  external: []      # 外部数据源 / API / 输入文件 / 后端服务 / 知识参考
```

分类规则：

- skills：命中 registry 已有 Skill 名称（含词边界，如 `smart-subtitle-processor 产物`）
- mcp：含 FTShare / MCP
- tools：Python / Whisper / jieba / pypinyin / ffmpeg / Bash 等本地工具
- external：数据源 / API / CSV / 后端 / 外部服务 / 知识 / 算法
- 无法分类条目归入 external 并标记 ambiguous

## 3. 工具实现与测试

`tools/dependencies-normalizer` v1.0.0（TypeScript，依赖仅 js-yaml，只读）。

`npm test`：**5/5 PASS**

| 测试 | 结果 |
| --- | --- |
| test-empty-deps | PASS |
| test-skill-dependency | PASS |
| test-mixed-categories | PASS |
| test-ambiguous-high-risk | PASS |
| test-real-18-analysis | PASS |

产物：`dependencies-normalized.json`（提案）+ `dependencies-normalization-report.md`（逐 Skill 明细）。

## 4. 18 Skill 分析结果

| skill_id | 风险 | 分类概要 |
| --- | --- | --- |
| usr-fin-data-validation | LOW | 无依赖 |
| usr-fin-report-writing | LOW | skills=1 |
| usr-fin-hot-commodity-hunter | LOW | skills=2, mcp=1 |
| usr-fin-commodity-panorama | LOW | mcp=1 |
| usr-fin-etf-analyst | LOW | skills=2, mcp=1 |
| usr-fin-macro-interpretation | LOW | skills=3 |
| usr-fin-ftshare-usage | LOW | mcp=1 |
| usr-fin-ict-analysis | LOW | tools=1, mcp=1, external=1 |
| usr-fin-trading-coach | LOW | tools=1, external=1 |
| usr-research-crop-weather | LOW | external=2 |
| usr-research-elnino | LOW | external=2 |
| usr-automation-agent-browser | LOW | tools=1, external=1 |
| usr-general-summarize | LOW | external=1 |
| usr-general-find-skills | LOW | 无依赖 |
| usr-general-self-improvement | LOW | 无依赖 |
| usr-fin-futures-market-analysis | MEDIUM | skills=3, tools=1, mcp=1 |
| usr-media-subtitle-processor | MEDIUM | tools=4 |
| usr-media-final-video-checker | MEDIUM | skills=1, tools=3 |

风险分布：**LOW 15 / MEDIUM 3 / HIGH 0**；歧义项：0。

## 5. 推荐迁移顺序

先 LOW（15 个，可低风险批量），后 MEDIUM（3 个，需人工复核）。

1. usr-general-find-skills / usr-general-self-improvement / usr-fin-data-validation（空依赖，直接改写）
2. usr-fin-report-writing（单 Skill 依赖）
3. usr-fin-ftshare-usage / usr-fin-commodity-panorama（单 MCP）
4. usr-fin-etf-analyst / usr-fin-hot-commodity-hunter（Skill + MCP）
5. usr-fin-macro-interpretation（3 个 Skill 依赖）
6. usr-fin-ict-analysis / usr-fin-trading-coach / usr-automation-agent-browser / usr-general-summarize / usr-research-crop-weather / usr-research-elnino（工具 + 外部）
7. usr-fin-futures-market-analysis / usr-media-subtitle-processor / usr-media-final-video-checker（MEDIUM，混合/多工具）

完整顺序见 `dependencies-normalized.json.recommended_order`。

## 6. 迁移约束

- 本阶段不迁移 registry 记录；实际迁移需另立任务。
- 迁移必须走 registry-updater plan → review → apply，仅修改 `dependencies` 字段。
- apply 前备份 registry.yaml 并记录 hash；apply 后 registry-validator 复验。
- 迁移建议按批：Batch A（LOW 15）→ Batch B（MEDIUM 3）。

## 7. 后续建议

1. 将 `dependencies` 结构纳入 registry-schema v1.3 候选（先跑通 18 条迁移再定稿）。
2. runtime-manifest 增加 `dependencies` 快照，供 runtime-loader 做依赖解析。
3. Workflow 引擎可基于结构化 dependencies 做前置依赖检查（W3）。
