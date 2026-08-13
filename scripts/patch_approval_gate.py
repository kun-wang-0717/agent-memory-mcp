# -*- coding: utf-8 -*-
"""把"人工核验许可门禁"补进治理文档，并创建提案模板与审批日志载体。"""
import io, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, 'docs')
REG = os.path.join(ROOT, 'code-registry')

def read(p):
    return io.open(p, encoding='utf-8').read()

def write(p, s):
    io.open(p, 'w', encoding='utf-8', newline='\n').write(s)

def insert_after(text, anchor, addition, label):
    if anchor not in text:
        raise SystemExit('ANCHOR NOT FOUND: ' + label)
    return text.replace(anchor, anchor + addition, 1)

def replace_once(text, old, new, label):
    if old not in text:
        raise SystemExit('OLD NOT FOUND: ' + label)
    if text.count(old) != 1:
        raise SystemExit('OLD NOT UNIQUE: ' + label)
    return text.replace(old, new, 1)

# ============ 1) 总方案文档 ============
p = os.path.join(DOCS, '代码资产治理总方案与分步实施计划.md')
t = read(p)

# 1.2 边界加许可条
t = insert_after(t,
    '- 对话临时代码也纳入：未建技能的对话代码同样要能管理。',
    '\n- 人工核验许可：**能力一经登记即锁定基线**——修改已登记能力、新建能力、登记上传都必须先获得人工许可，未获许可不得落地。Agent 不得自我批准，许可只能来自用户明确确认。',
    '1.2 boundary')

# 决策记录表加第 12 行
t = insert_after(t,
    '| 11 | 对话临时代码能否管理 | 能：dialog_code_registry.py 扫描分类 + code-registry/ 登记表 + 生命周期 | 工具+试点（VeighNa） |',
    '\n| 12 | 已登记能力/新建/上传要不要许可 | **要**：人工核验许可门禁（SG020），无许可 BLOCK；Agent 不得自我批准 | 定案（机制待实现） |',
    'decision table row 12')

# 3.4 人工核验许可门禁（插在 ## 4 前）
sec34 = '''
### 3.4 人工核验许可门禁（Human Approval Gate）

**关键约束**：能力登记属于"基线资产"，任何变更都必须经过人工核验并取得许可；未获许可的变更禁止落地。
自动校验（SG019 登记完整性）与人工许可（SG020 变更许可）是两道不同的闸，前者查"有没有登记"，后者查"变更有没有被批准"。

**必须许可的场景**：

| 场景 | 说明 |
| --- | --- |
| 修改已登记能力 | 改 signature / entry / purpose、删除、合并已登记条目 |
| 新建能力 | 新脚本或新函数首次登记到 code.capabilities |
| 登记上传 | 把对话代码 promote 为技能脚本、把登记表/能力清单上传进技能库 |

**流程**：

```
变更提案（diff + 理由 + 影响面 + 复用处）
  → 自动校验 SG019（登记完整）
  → 提交人工核验（向用户展示提案，等待明确 approve / reject / 需修改）
  → 批准：写入 capabilities（approved 字段）+ 审批日志 APPROVAL_LOG.md
  → 拒绝：不落地，提案留痕
  → 无许可：校验器 SG020 BLOCK，禁止登记 / 上传 / promote
```

**载体**：
- 技能级：`code.capabilities` 每条含 `approved: {by, at, note}`（登记即许可痕迹）。
- 治理级：`code-registry/APPROVAL_LOG.md`（时间线：变更提案 → 批准人 → 结论 → 影响面）。
- 模板：`docs/能力变更许可提案模板.md`（每次变更先用模板出提案）。

**对 Agent 的硬约束**：Agent 不得自我批准；任何能力变更先出提案给用户，获得明确许可后才写库；无许可一律不落地（SG020 BLOCK）。

'''
t = insert_after(t, '## 4. 现状基线（实证，2026-08-12）', sec34, 'sec 3.4')

# 4.2 欠账表加许可行
t = insert_after(t,
    '| VeighNa 13 个 backup 清理 | 清单就绪，未执行 | 用户确认后删除 |',
    '\n| 人工核验许可门禁（SG020） | 未实现 | 实现 + APPROVAL_LOG.md + 提案模板就位 |',
    '4.2 approval row')

# Phase 2：在 2.4 SG019 后插入 2.5 SG020，原 2.5 顺延 2.6
t = replace_once(t,
    '  4. SG019 实现（2.4）：validate_skill_yaml.py 增加能力登记完整校验（AST 实际函数 ⊆ capabilities；entry 存在；signature 一致）→ 先 WARN 过渡，观察期后 BLOCK。',
    '  4. SG019 实现（2.4）：validate_skill_yaml.py 增加能力登记完整校验（AST 实际函数 ⊆ capabilities；entry 存在；signature 一致）→ 先 WARN 过渡，观察期后 BLOCK。\n  5. 人工许可门禁（2.5）：SG020 变更许可校验（capabilities 条目含 approved；与已批准基线出现未许可 diff → BLOCK）；审批日志 APPROVAL_LOG.md 就位；能力变更许可提案模板投入使用；存量补登记（2.1）以一次批量许可记录收口。',
    'phase2 insert 2.5')
t = replace_once(t,
    '  5. 约定固化（2.5）：观察 1–2 周后，把"开发前先查登记表"写入 AGENTS.md。',
    '  6. 约定固化（2.6）：观察 1–2 周后，把"开发前先查登记表 + 变更需人工许可"写入 AGENTS.md。',
    'phase2 renumber 2.6')

# Phase 3：加登记上传需许可
t = replace_once(t,
    '  4. 约定固化（3.4）：观察后把"先查 code-registry"写入 AGENTS.md。',
    '  4. 约定固化（3.4）：观察后把"先查 code-registry"写入 AGENTS.md。\n  5. 上传需许可（3.5）：对话代码 promote 为技能脚本 / 登记表上传技能库，必须先出变更提案并经用户批准（走 3.4 门禁 + skill-creator-validator）。',
    'phase3 add 3.5')

# Phase 5：5.2 扩展
t = replace_once(t,
    '  2. 文档合并（5.2）：docs/ 四份提案收敛到本总方案 + 各机制文档更新为"已定版"；AGENTS.md 更新工作约定。',
    '  2. 文档合并（5.2）：docs/ 四份提案收敛到本总方案 + 各机制文档更新为"已定版"；AGENTS.md 更新工作约定（含"变更需人工许可"）。\n  3. 许可闭环核查（5.3）：抽查 APPROVAL_LOG.md 与 capabilities approved 字段一致，无"未许可变更"漏网。',
    'phase5 add 5.3')
t = replace_once(t,
    '  3. 观察期回顾（5.3）：2 周后按实际回归情况，把阶段化规则（WARN→BLOCK）定版。',
    '  4. 观察期回顾（5.4）：2 周后按实际回归情况，把阶段化规则（WARN→BLOCK）定版。',
    'phase5 renumber 5.4')

# 原则表加人工许可
t = insert_after(t,
    '| 登记是义务 | 新建代码实现的功能必须登记；未登记由校验器拦截 |',
    '\n| 人工核验许可 | 已登记能力修改 / 新建能力 / 登记上传必须人工许可；无许可 SG020 BLOCK；Agent 不得自我批准 |',
    'principle table')

# 8 文档工具加模板与日志
t = insert_after(t,
    '| code-registry/veighna-auto-trade.* | 对话代码正式登记试点产物 |',
    '\n| docs/能力变更许可提案模板.md | 变更提案模板（修改/新建/上传前必填，供人工核验） |\n| code-registry/APPROVAL_LOG.md | 人工许可日志（变更提案 → 批准人 → 结论 → 影响面） |',
    'doc index table')

write(p, t)
print('OK 总方案文档:', p)

# ============ 2) 能力登记与索引机制.md ============
p2 = os.path.join(DOCS, '能力登记与索引机制.md')
t2 = read(p2)

# 状态区加关键约束
t2 = insert_after(t2,
    '> 目标：**新建代码实现的功能必须登记**，技能随时知道"自己已实现过什么"。',
    '\n> 关键约束：**人工核验许可**——能力一经登记即锁定基线；修改已登记能力、新建能力、登记上传都必须先获得人工许可，未获许可不得落地（SG020 BLOCK）。',
    'cap idx key constraint')

# 2.1 schema 示例加 approved 字段（在 added 行后）
t2 = replace_once(t2,
    '        added: 2026-08-12             # 登记日期',
    '        added: 2026-08-12             # 登记日期\n        approved:                     # 人工许可痕迹（变更/新建后由用户批准填写）\n          by: user                    # 批准人（仅用户，Agent 不得自我批准）\n          at: 2026-08-12              # 批准日期\n          note: 一次批量补登记许可    # 可选：许可说明',
    'cap idx schema approved')

# 3 闭环流程：登记后加人工许可节点
t2 = replace_once(t2,
    '''新建/修改代码（新脚本或新函数）
  └─> 登记到 skill.yaml code.capabilities（added 日期）
       └─> generate_capability_index.py --check   # 未登记 -> missing 提示
            └─> skill-creator-validator SG019      # 未登记 -> WARN（阶段化 BLOCK）
                 └─> 生成器渲染 CODE_INDEX.md       # 人读层同步
                      └─> Agent 执行技能先查索引，命中直接复用''',
    '''新建/修改代码（新脚本或新函数）
  └─> 生成变更提案（docs/能力变更许可提案模板.md）
       ├─> 人工核验许可（用户 approve / reject）     # ★ 关键闸：无许可不落地
       │    └─> 批准后登记到 skill.yaml code.capabilities（added + approved 字段）
       │         └─> generate_capability_index.py --check   # 未登记 -> missing 提示
       │              └─> skill-creator-validator SG019      # 未登记 -> WARN（阶段化 BLOCK）
       │                   └─> SG020 变更许可               # 无 approved / 未许可 diff -> BLOCK
       │                        └─> 生成器渲染 CODE_INDEX.md # 人读层同步
       │                             └─> Agent 执行技能先查索引，命中直接复用
       └─> 拒绝/需修改：不落地，提案留痕''',
    'cap idx flow')

# 4 校验规则草案：加 SG020 行
t2 = insert_after(t2,
    '| SG019 | 能力登记完整（AST 实际函数 ⊆ code.capabilities 登记；登记 entry 存在；signature 一致） | WARN（阶段化→BLOCK） | 新增 `fmt_ts()` 未登记 / entry 路径不存在 |',
    '\n| SG020 | 变更许可（已登记能力修改 / 新建 / 登记上传必须有人工许可；capabilities 条目含 approved；与已批准基线无未许可 diff） | BLOCK | 修改已批准能力无 approved 记录 / 未许可 diff 写入 |',
    'cap idx SG020 row')

# 新增"人工核验许可门禁"章节（插在 ## 5 前）
sec5 = '''
## 4.5 人工核验许可门禁（关键约束）

- **Agent 不得自我批准**：许可只能来自用户明确确认（approve / reject / 需修改）。
- **必须许可的场景**：修改已登记能力（改签名/入口/用途、删除、合并）；新建能力（首次登记）；登记上传（promote 到技能库）。
- **落地载体**：capabilities 条目 `approved` 字段 + `code-registry/APPROVAL_LOG.md` 时间线 + 提案模板。
- **无许可的后果**：SG020 BLOCK，禁止登记 / 上传 / promote。

'''
t2 = insert_after(t2, '## 5. 存量补登记（一次性）', sec5, 'cap idx sec 4.5')

# 5 存量补登记注明许可
t2 = replace_once(t2,
    '## 5. 存量补登记（一次性）',
    '## 5. 存量补登记（一次性，同样需人工许可）',
    'cap idx sec5 title')

write(p2, t2)
print('OK 能力登记与索引机制.md:', p2)

# ============ 3) 对话临时代码登记机制.md ============
p3 = os.path.join(DOCS, '对话临时代码登记机制.md')
t3 = read(p3)

# 生命周期闭环加许可
t3 = replace_once(t3,
    '''       └─ 人工确认登记表 → 有价值的功能复用/升级
            ├─ 复用于后续对话（查登记表命中直接调用）
            └─ 升级为技能脚本（走 skill-creator-validator，进入技能治理）''',
    '''       └─ 人工确认登记表 → 有价值的功能复用/升级
            ├─ 复用于后续对话（查登记表命中直接调用）
            └─ 升级为技能脚本（★ 先出变更提案 → 人工许可 → 走 skill-creator-validator）''',
    'dialog flow promote')

# 5 与技能治理的关系：注明许可
t3 = replace_once(t3,
    '- 升级路径：对话代码中反复使用、稳定成熟的功能 → promote 为技能脚本（唯一入口 skill-creator-validator）。',
    '- 升级路径：对话代码中反复使用、稳定成熟的功能 → promote 为技能脚本（唯一入口 skill-creator-validator）。\n- **promote/登记上传必须人工许可**：先按 `docs/能力变更许可提案模板.md` 出变更提案，用户批准后写入审批日志（`code-registry/APPROVAL_LOG.md`），再走技能治理；未获许可不得上传。',
    'dialog promote approval')

write(p3, t3)
print('OK 对话临时代码登记机制.md:', p3)

# ============ 4) 新建提案模板 ============
tmpl = '''# 能力变更许可提案模板（Capability Change Proposal）

> 用途：任何"修改已登记能力 / 新建能力 / 登记上传"在落地前，必须先按本模板生成提案，提交人工核验并取得许可。
> 原则：**Agent 不得自我批准**；未获用户许可的变更禁止写入 skill.yaml code.capabilities、禁止 promote 上传（SG020 BLOCK）。

## 1. 提案元信息

- 提案编号：CCP-YYYYMMDD-NNN
- 日期：YYYY-MM-DD
- 提出方：<Agent / 对话任务>
- 变更类型：新建能力 ｜ 修改已登记能力 ｜ 登记上传（promote）
- 影响技能：<skill_id>

## 2. 变更内容（diff 摘要）

| 对象 | 变更前 | 变更后 |
| --- | --- | --- |
| capabilities 条目 / 脚本 / 签名 | ... | ... |

## 3. 变更理由

<为什么需要新建 / 修改 / 上传；复用处与收益>

## 4. 影响面

- 是否影响其他技能 / 对话项目：
- 是否改变现有调用方：
- 是否需要更新 CODE_INDEX.md / requirements / external_code：

## 5. 自动校验结果（SG019 等）

<登记完整性 / 脚本存在性 / 依赖声明等>

## 6. 人工核验结论（由用户填写）

- [ ] 批准
- [ ] 拒绝（理由：...）
- [ ] 需修改（要求：...）
- 批准人：____________
- 日期：____________

## 7. 落地记录

- 写入位置：skill.yaml code.capabilities（approved 字段）
- 审批日志条目：code-registry/APPROVAL_LOG.md 第 __ 行
'''
write(os.path.join(DOCS, '能力变更许可提案模板.md'), tmpl)
print('OK 提案模板:', os.path.join(DOCS, '能力变更许可提案模板.md'))

# ============ 5) 新建审批日志 ============
log = '''# 能力变更许可日志（APPROVAL LOG）

> 原则：能力一经登记即锁定基线；修改已登记能力、新建能力、登记上传都必须获得人工许可，未获许可不得落地（SG020 BLOCK）。
> 记录规则：每次变更提案 → 批准人 → 时间 → 结论 → 影响面，**追加不覆盖**。

| 日期 | 变更类型 | 对象 | 提案 / 理由 | 结论 | 批准人 |
| --- | --- | --- | --- | --- | --- |
| 2026-08-12 | 登记上传（试点） | code-registry/veighna-auto-trade.*（19 条登记 + 13 清理清单） | 对话临时代码登记试点落地 | 批准 | 用户（对话确认） |

> 待办：Phase 2.1 存量能力批量补登记时，在此追加一次批量许可记录（含 12 个技能、126 个函数）。
'''
write(os.path.join(REG, 'APPROVAL_LOG.md'), log)
print('OK 审批日志:', os.path.join(REG, 'APPROVAL_LOG.md'))

print('ALL_PATCHES_DONE')