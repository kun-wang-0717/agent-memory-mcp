# SKILL_CREATOR_VALIDATOR_DESIGN（Skill Creator Validator v1 设计报告）

> 日期：2026-08-06 | 状态：platform-governance，Ready for Review

## 1. 架构说明

`skills/skill-creator-validator/` 是 Skill Runtime Platform 的 **Skill 创建唯一入口**，位于平台最前端：

```text
用户需求
  ↓
skill-creator-validator
  ├── Skill 创建规范化（9 步流程）
  └── Validation Gate（SG001-SG009）
        ↓
Generated Skill + validation report
        ↓
registry proposal → Review → Adapter → Sync → Runtime
```

职责：

1. 根据用户需求生成新的 Skill（标准化目录）。
2. 保证生成 Skill 符合 Skill Runtime Platform 标准。
3. 生成验证报告（PASS / WARN / BLOCK）。
4. 生成后续治理文件：registry proposal / adapter proposal / workflow candidate。

禁止：修改 registry.yaml / baseline / 已有 Skill；自动 enable / sync / 部署。

## 2. 目录结构

```text
skills/skill-creator-validator/
├── SKILL.md                    # Purpose/Trigger/Input/Creation Process/Rules/Gate/Output/Failure
├── skill.yaml                  # Manifest v1（platform-governance）
├── README.md
├── references/
│   ├── skill-creation-standard.md
│   ├── registry-compatibility.md
│   ├── dependency-schema-guide.md
│   ├── adapter-compatibility.md
│   ├── workflow-compatibility.md
│   └── validation-rules.md
├── scripts/
│   ├── validate_skill_structure.py   # SG001/SG002/SG008
│   ├── validate_skill_yaml.py        # SG003-SG007
│   └── generate_skill_report.py      # 汇总 SG001-SG009 + 提案生成
└── tests/
    ├── valid-skill.yaml
    ├── invalid-skill.yaml
    ├── validation-test.yaml          # 4 用例驱动
    └── fixtures/                     # valid-skill / no-yaml / bad-deps / no-workflow
```

## 3. 创建流程

固定 9 步：需求分析 → Skill 设计 → 生成目录 → 生成 skill.yaml → 生成 SKILL.md → 生成 dependencies → 生成 tests → 执行 validation → 输出 proposal。

默认策略：manifest.version=v1 / lifecycle=draft / review=pending / approval_required=true / context_strategy=manual_only / disable_model_invocation=true；依赖为结构化 `{skills,tools,mcp,external}`；不绑定任何 Agent 平台。

## 4. 验证规则（SG001-SG009）

| 规则 | 检查 | 结果 |
| --- | --- | --- |
| SG001 | 缺少 SKILL.md | BLOCK |
| SG002 | 缺少 skill.yaml | BLOCK |
| SG003 | manifest 非 v1 | BLOCK |
| SG004 | dependencies 格式错误（字符串列表等） | BLOCK |
| SG005 | 缺少 review 字段 | BLOCK |
| SG006 | context_strategy 非 manual_only | BLOCK |
| SG007 | 绑定 Agent 平台 | WARN |
| SG008 | 缺少 tests | WARN |
| SG009 | 无 workflow 建议 | WARN（platform-governance 豁免） |

判定：PASS（无 BLOCK/WARN）/ WARN（可人工确认）/ BLOCK（禁止进入 registry）。失败输出含 `rule / error / fix suggestion`，禁止 PASS 假报告。

## 5. 测试结果

`tests/validation-test.yaml` 4 用例全部通过：

| 用例 | fixture | 期望 | 实际 | 退出码 |
| --- | --- | --- | --- | --- |
| Case 1 标准 Skill | fixtures/valid-skill | PASS | PASS | 0 |
| Case 2 缺少 skill.yaml | fixtures/no-yaml | BLOCK | BLOCK | 2 |
| Case 3 错误 dependencies | fixtures/bad-deps | BLOCK | BLOCK | 2 |
| Case 4 无 workflow | fixtures/no-workflow | WARN | WARN | 1 |

自检（对本技能自身执行 Gate）：**PASS**，并生成 validation-report.json / registry-proposal.yaml / adapter-proposal.yaml / workflow-candidate.yaml。

平台 skill-check：C1/C3/C4/C5/C6 PASS；C2 枚举差异（见第 7 节限制）。

## 6. 与 registry / adapter / runtime 的关系

- **registry**：输出 registry proposal（candidate，manifest=draft / review=pending），不直接写入 registry.yaml；须走 registry-updater plan → review → apply。
- **adapter**：输出 adapter proposal（enabled=false / approval_required=true / deployment_status=draft），不实例化。
- **runtime**：生成的 Skill 满足 runtime-loader 可加载条件（SKILL.md + skill.yaml + tests），同步由 skill-sync 负责，本技能不触发。
- **workflow / router**：输出 workflow candidate（含 trigger intent），供 workflow-registry 与 skill-router 后续注册。

## 7. 已知限制与建议

1. **skill-check C2 枚举差异**：平台 skill-check 的 category/type/tier/owner 枚举面向业务 registry 技能（finance/media/research/engineering/automation/general 等），尚不包含 platform-governance。建议后续扩展 skill-check 枚举以识别 platform-governance 分类（本任务未修改工具）。
2. **SG009 豁免规则**：platform-governance 类技能无业务编排需求，自动豁免 workflow 建议；业务类技能仍强制评估。
3. **提案为候选**：registry/adapter/workflow 提案均为候选文件，进入治理流水线前需人工 review。

## 8. 最终状态

```text
Skill Status:
  type: platform-governance
  gate: SG001-SG009 PASS（自检 PASS，4/4 用例通过）
  registry: proposal（未写入）
  adapter: proposal（未实例化）
  sync: 未执行
  enabled: false
  status: Ready for Review
```

## 9. 平台注册（2026-08-06 追加）

skill-creator-validator 已接入路由层，确保"创建 Skill"类请求命中平台入口而非 Codex 自带 creator：

- **workflow-registry.yaml**：注册 workflow `skill-creator-validator`（agent_type=utility-agent / risk=LOW），trigger intents = 创建Skill / 创建技能 / 新增能力 / 开发插件能力 / 扩展Agent能力 / 做一个Skill；steps = [create_and_validate → skill-creator-validator]。
- **router-rules.yaml**：skill_triggers 增加 `skill-creator-validator`（同上关键词）。
- **工具适配**：workflow-validator 与 dependencies-validator 新增 platform skills 识别（`<project>/skills/` 目录，不在 registry 中，无 adapter，由平台直接执行）；skill-router 支持自然语言变体匹配（"创建XXX Skill"命中"创建Skill"）。
- **真实验证**：
  - `skill-router resolve "创建一个ETF资金流分析Skill"` → workflow=skill-creator-validator，confidence 0.95
  - `resolve "新增能力" / "开发插件能力" / "扩展Agent能力"` → skill-creator-validator
  - workflow-validator：Registry PASS | 5 workflows（WR1-WR5 全 PASS）
  - dependencies-validator：D1-D5 全 PASS
  - 无关请求（如"帮我写一首诗"）仍走 fallback，无误伤

## 10. 人工 Review 提示（2026-08-06 追加）

创建完成后，`generate_skill_report.py` 显式输出人工 Review 提示：

- **PASS/WARN**：终端提示"下一步：人工 Review（手动触发）"，列出待审产物（validation-report / registry-proposal / adapter-proposal / workflow-candidate），并生成 `review-request.md`（Review 清单 + 触发指引）。
- **BLOCK**：终端提示"修复后重跑（禁止进入 registry）"，逐项输出 rule / error / fix。
- 所有写入步骤保持手动触发，禁止自动执行。

## 11. 单命令部署（2026-08-06 追加）

人工 Review 通过后，三条手动命令合并为一条自然语言命令（`tools/skill-deploy` v1.0.0）：

```powershell
node tools/skill-deploy/src/index.ts deploy --skill <skill_id> --reason "批准并部署 <skill_id>" --confirm [--freeze-baseline] [--enable]
```

一次完成：Gate 复核 → registry 备份（backup/ + sha256）→ registry 写入新条目 → dependencies-registry 更新 → mapping 登记 → adapter 实例创建（enabled=false / approval_required=true / draft）→ skill-sync 同步 runtime → 验证（registry-validator / dependencies-validator / runtime-loader / baseline-guard）→ 生成 `DEPLOY_REPORT_<skill_id>.md`（before/after hash + 变更 + 回滚 + 待办）。

可选旗标：

- `--freeze-baseline`：部署后立即冻结 baseline v2.2（`registry-baseline-v2.2.json` + `BASELINE_V22_FREEZE_REPORT.md`），baseline-guard 转 PASS。
- `--enable`：部署后批准 enable（adapter enabled=true / deployment_status=approved + mapping 同步 + 重新 sync + adapter-check），生成 `ENABLE_REPORT_<skill_id>.md`。

独立子命令：`skill-deploy freeze-baseline` / `skill-deploy enable --skill <id> --reason "..."`。

安全约束：必须 `--confirm`（即人工批准，原因写入报告）；Gate BLOCK 拒绝部署；重复部署 BLOCK；enable 是独立批准动作。

已注册路由触发（workflow `skill-deploy`）：批准并部署 / 发布技能 / 上线技能 / 部署技能。

### Baseline v2.2 已冻结（2026-08-06）

- `registry-baseline-v2.2.json`：官方治理基线（registry hash `60BFEC18...`，content_hash 与 v2.1 一致——当前 registry 未变化）。
- baseline-guard compare（v2.2 vs registry）：**PASS，changes=0**。
- v2.1（adapter-ready）保留为历史快照；后续 skill-deploy 验证默认比较 v2.2。
