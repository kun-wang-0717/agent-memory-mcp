# Agent Memory MCP —— 多 Agent 通用长期记忆管理系统

> 把「技能平台管理 + 能力管理 + 语义/情景记忆」合为一套系统、一个 MCP。
> 任何新 agent 接入一个 MCP，即获得全部技能与能力 + 全部语义/情景记忆；工作中产生的新能力可自动沉淀回中央库，被所有 agent 共享。

## 是什么

- 技能/能力库：自研 `skill-runtime-platform`（技能管理平台：registry / adapter / sync / router / workflow / quality-gate / tools），文件 + git 单一事实源
- 语义/情景记忆：Mem0 OSS 库内嵌（Apache-2.0），与自研层合并为一个 MCP
- 存储：Qdrant 向量库 + SQLite 历史 + sentence-transformers / fastembed embedding，中文 dense 检索主力

## 目录结构

| 路径 | 内容 |
| --- | --- |
| `mcp-server/` | 统一记忆 MCP server（Python + mem0ai，`launch_mcp_server.py` 为 stdio 入口，独立 venv） |
| `scripts/` | 能力治理脚本（SG 校验、code_asset_audit、capability index、memory_migration_validate、setup_mcp_venv 等） |
| `poc/` | mem0 选型实测 |
| `skill-runtime-platform/` | 技能管理平台框架（tools / adapters / workflows / mappings / docs + schema 与模板） |
| `opencode.json` | 项目级 opencode 接入示例 |

> 注：个人技能、个人文档、代码登记与记忆数据不在此公开仓库中。

## MCP 工具（12 个）

`memory_add` / `memory_search` / `memory_get` / `memory_list` / `memory_update` / `memory_stats`
+ `capability_search` / `capability_register` / `capability_status`
+ `skill_get` / `memory_audit` / `system_health`

## 快速开始

```powershell
# 1. 创建独立 venv
cd mcp-server
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt

# 2. 启动（stdio）
.venv\Scripts\python launch_mcp_server.py
```

### 接入各 agent（stdio 同一条命令）

| agent | 配置位置 | 方式 |
| --- | --- | --- |
| Codex 桌面端 | 设置 → MCP servers → Add server（STDIO） | GUI |
| codex CLI | `codex mcp add agent-memory-mcp -- <command> <args...>` | 命令 |
| opencode | `opencode mcp add agent-memory-mcp -- <command> <args...>` | 命令 |
| Claude Code | `claude mcp add -s user agent-memory-mcp -- <command> <args...>` | 命令 |
| Cursor | 设置 → MCP → Add new MCP server | GUI |

## License

- 本仓库自研部分：MIT
- 内嵌 Mem0：Apache-2.0
