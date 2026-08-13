# Dependencies Schema v1

> 版本：v1 | 日期：2026-08-06 | 状态：Design（分析工具已就绪，registry 记录暂不迁移）

## 1. 背景

Registry v1.2 中 `dependencies` 为 v1.1 遗留的扁平混合数组，例如：

```yaml
dependencies:
  - FTShare MCP
  - financial-data-validation
  - Python
```

数组无法区分依赖类型，运行时无法判断哪些是 Skill 依赖、哪些是 MCP / 工具 / 外部数据。

## 2. 目标格式

```yaml
dependencies:
  skills: []        # 依赖的 User Skill（skill_id 或 name）
  tools: []         # 本地工具 / 运行时 / 库（Python、Whisper、jieba、ffmpeg 等）
  mcp: []           # MCP 服务（FTShare MCP）
  external: []      # 外部数据源 / API / 输入文件 / 后端服务 / 知识参考
```

## 3. 分类规则

| 类别 | 判定 | 示例 |
| --- | --- | --- |
| skills | 命中 registry 已有 Skill name/skill_id | financial-data-validation、ftshare-mcp-tool-usage |
| tools | 本地工具 / 运行时 / 库关键词 | Python、Whisper、jieba、pypinyin、ffmpeg、Bash |
| mcp | 含 FTShare / MCP | FTShare MCP、FTShare MCP 服务 |
| external | 数据源 / API / 文件 / 服务 / 知识 / 算法 | 天气数据源、NOAA/CPC、券商 CSV、inference.sh 后端 |

无法明确分类的条目归入 `external` 并标记 `ambiguous: true`，需要人工确认。

## 4. 迁移约束

- 本阶段只设计 schema + 分析，**不修改 registry.yaml 中任何记录**。
- 迁移顺序建议：LOW 风险（纯分类）→ MEDIUM 风险（混合数组）→ HIGH 风险（歧义项）。
- 每个 Skill 迁移必须走 registry-updater plan → review → apply，且只能修改 `dependencies` 字段。

## 5. 相关工具

- `tools/dependencies-normalizer`：旧数组 → 新对象（只读分析，输出提案，不写 registry）。
- 输出：`dependencies-normalization-report.md` + `dependencies-normalized.json`（提案）。
