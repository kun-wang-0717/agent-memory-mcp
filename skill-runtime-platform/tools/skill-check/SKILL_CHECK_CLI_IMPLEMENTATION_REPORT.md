# skill-check CLI v1 实现报告

> 日期：2026-08-06 | 状态：已实现并通过测试（只验证，不部署）

## 1. 实现文件列表

位置：`~/Projects/user-skills/tools/skill-check/`

| 文件 | 职责 |
|---|---|
| `package.json` | 项目元数据；`bin.skill-check` 指向 src/index.ts（Node ≥ 22.18 原生运行 TS） |
| `tsconfig.json` | 严格模式类型检查（`npm run typecheck`） |
| `src/index.ts` | CLI 入口：参数解析、调用 runCheck、终端摘要、Markdown 落盘、JSON 输出、退出码 |
| `src/checker.ts` | 类型定义 + C1–C6 编排（runCheck）与整体状态聚合 |
| `src/structure-checker.ts` | C1 目录结构 + C6 引用路径检查 |
| `src/manifest-checker.ts` | C2 Manifest 字段/枚举校验 + C3 Invocation 一致性校验 |
| `src/token-checker.ts` | C5 SKILL.md 大小 / token 估算（字符数/4）/ context 预算一致性 |
| `src/dependency-checker.ts` | C4 依赖静态检查（skills/tools/mcp；不执行） |
| `src/report-generator.ts` | Markdown 报告（SKILL_CHECK_REPORT.md）与 JSON 序列化 |
| `schemas/skill-manifest.schema.yaml` | Manifest v1 字段/枚举校验依据 |
| `tests/run-tests.mjs` | 测试运行器（3 用例，捕获退出码与 JSON） |
| `tests/examples/test-fail-missing-manifest/` | 缺 skill.yaml 夹具 |
| `tests/output/` | 测试产物（SKILL_CHECK_REPORT.md + result.json + test-results.json） |
| `examples/README.md` | 使用示例 |
| `README.md` | 安装/使用/规则/退出码文档 |

## 2. C1–C6 实现情况

| 检查 | 实现 | 结果判定 |
|---|---|---|
| C1 Structure | SKILL.md/skill.yaml/README 存在性 + references/templates/scripts/tests 目录 | SKILL.md 或 skill.yaml 缺失 = FAIL；README 缺失 = WARN；目录缺失 = WARN（记入 details） |
| C2 Manifest | 15 个必填字段 + 枚举（category/type/tier/owner/invocation.mode/context.strategy/context_cost/lifecycle.status/agents.supported）+ SemVer | 缺失/非法 = FAIL，输出缺失字段列表 |
| C3 Invocation | manual ⇒ disable_model_invocation=true；always_available ⇒ context_cost≠large；disable=true ⇒ strategy≠always_available | 冲突 = FAIL |
| C4 Dependencies | 静态读取 dependencies.{skills,tools,mcp}；引用的 Skill 与同目录/registry 比对 | 引用不存在 = FAIL；不执行依赖 |
| C5 Size/Token | SKILL.md ≤8KB PASS / 8–16KB WARN / >16KB FAIL；tokens≈字符数/4；声明显著漂移或预算不一致 = WARN | 见规则 |
| C6 References | 解析 SKILL.md 的 markdown 链接/反引号路径/目录前缀引用，逐个校验存在性 | 引用不存在 = FAIL；空目录 = WARN |

## 3. 测试结果

`npm test` 全部通过（详见 [SKILL_CHECK_TEST_REPORT.md](./SKILL_CHECK_TEST_REPORT.md)）：

| 用例 | 期望退出码 | 实际退出码 | Result |
|---|---|---|---|
| test-valid-skill（financial-data-validation） | 1 | 1 | WARN |
| test-large-skill（etf-trading-analyst） | 1 | 1 | WARN |
| test-fail-missing-manifest（缺 skill.yaml） | 2 | 2 | FAIL |

退出码语义验证：PASS=0 / WARN=1 / FAIL=2 正确。类型检查 `npx tsc --noEmit` 通过。

## 4. 限制

1. **token 口径差异**：CLI 按任务规范用“字符数/4”估算；Pilot 迁移的 skill.yaml 使用中文加权估算，因此中文技能出现 C5 漂移 WARN（预期行为，非缺陷）。后续统一口径后漂移消失。
2. **依赖检查为静态**：仅校验声明与引用存在性；不验证 MCP 可用性、工具是否安装（属于 adapter-check 范围）。
3. **C6 引用提取为启发式**：覆盖 markdown 链接、反引号路径与常见目录前缀；非常规写法可能漏检。
4. **原生 TS 运行**：依赖 Node ≥ 22.18；旧版本 Node 需先 `tsc` 构建。
5. **不修改任何 Skill**：工具只读输入目录；报告默认写到当前目录或 `--out` 指定目录，不会写回 Skill 目录。

## 5. 下一步建议

1. **统一 token 口径**：把三个已迁移 Skill 的 skill.yaml `estimated_tokens` 更新为 CLI 口径（或在工具中增加 `--cjk-weighted` 选项），消除漂移 WARN。
2. **接入 registry**：在 registry.yaml 增加 `quality_gate_status`，由本工具 JSON 输出回填（需单独批准）。
3. **接入 adapter-check**：复用 C4 依赖结果与 C5 预算结果作为 adapter-check 的输入。
4. **npm link 全局安装**：方便任意目录直接调用 `skill-check`。
5. **扩展测试**：增加 always_available/large 冲突夹具、引用缺失夹具、枚举非法夹具。
