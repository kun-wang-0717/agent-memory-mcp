# REAL_PROJECT_TEST_PLAN（Skill Runtime Platform Completion v1 · Phase 6）

> 日期：2026-08-06 | 状态：测试规范（只建立规范，不制造模拟数据，不执行）

## 1. 目标

使用**真实数据**验证 Skill Runtime Platform 端到端运行能力：

- 金融：真实行情数据 → workflow → 报告
- 视频：真实视频文件 → workflow → 成品

禁止：模拟数据、虚构来源、伪造时间戳。

## 2. 通用执行规范

1. 每个测试记录：执行时间、输入文件/数据源、工具调用记录、输出产物 hash。
2. 结果分级：PASS / WARN / FAIL；FAIL 必须记录失败阶段与原因，不改 Skill。
3. 数据来源必须可追溯（FTShare MCP 工具名、文件路径、API）。
4. 金融报告发布前必须过 financial-data-validation（Data Quality Score >= 90）。
5. 每个测试输出 JSON 结果（字段见各用例）。

---

## 3. 金融测试（Financial Real-Data Tests）

### F1：commodity-research workflow（真实行情）

输入：

- FTShare MCP 实时/历史行情（主连/主力合约 K 线）
- 交易所持仓排名数据（席位）
- 当日财经数据/新闻（真实来源）

流程：

```text
futures-hot-commodity-hunter
  ↓
commodity-long-short-panorama
  ↓
futures-market-analysis
  ↓
financial-report-writing
```

验证点：

- 数据来源：每项行情/持仓/新闻可追溯至 FTShare 工具调用或已声明来源，无虚构
- 分析链：热点扫描 → 多空博弈 → 全市场分析 结果逐级一致
- 报告输出：符合 financial-report-writing 规范；Data Quality Score >= 90
- 时间一致性：分析日期与行情日期一致，无未来数据污染

输出：

```json
{
  "workflow_id": "commodity-research",
  "input_sources": [],
  "steps": [],
  "data_quality_score": 0,
  "report_path": "",
  "status": "PASS|WARN|FAIL"
}
```

### F2：etf-analysis workflow（真实 ETF 数据）

输入：

- FTShare MCP ETF 行情、份额、资金流数据

流程：

```text
etf-trading-analyst
  ↓
financial-data-validation
  ↓
financial-report-writing
```

验证点：

- ETF 评分字段（趋势/资金/价格/相对强弱/风险收益比）与真实数据一致
- 风险模块与数据核验结果一致
- 交易计划（买入/止损/目标/仓位）可追溯到数据依据
- 报告输出符合规范

### F3：数据核验强制 gate

所有金融 workflow 输出报告前必须执行：

```text
financial-data-validation
```

要求：

- 价格/成交量/持仓量/资金流与指定日期真实行情一致
- 无日期错误、无未来数据污染
- 事实 / 分析 / 预测 明确区分
- Data Quality Score < 90 禁止发布正式报告

---

## 4. 视频测试（Video Real-File Tests）

### V1：chinese-video-production workflow（真实视频）

输入：

- 真实 SRT 字幕文件（含中文）
- 真实 MP4 视频文件（音轨与字幕对应）

流程：

```text
smart-subtitle-processor
  ↓
final-video-checker
```

验证点：

- 字幕：编号连续、时间轴无重叠、无空行；Whisper 复检缺字/错字/标点/同步
- 拼音：jieba + pypinyin 生成 `*_pinyin.json`，词对齐准确
- 双语：生成 `*_cn_en.md`，翻译自然、术语一致
- 最终检查：三层 ASS（拼音/中文/英文）word alignment；无缺失 cue；快速预览帧；最终 MP4 渲染成功

输出：

```json
{
  "workflow_id": "chinese-video-production",
  "input_srt": "",
  "input_mp4": "",
  "pinyin_json": "",
  "bilingual_md": "",
  "final_mp4": "",
  "checks": {},
  "status": "PASS|WARN|FAIL"
}
```

### V2：产物完整性检查

- 最终 MP4 时长与源视频一致
- 三层字幕与音频对齐抽查（3 个时间点）
- 渲染日志无 ERROR

---

## 5. 执行前置条件

| 依赖 | 状态要求 |
| --- | --- |
| FTShare MCP | 可访问，`tools/list` 正常 |
| ffmpeg / whisper / jieba / pypinyin | 已安装可用 |
| 真实金融数据文件或 API 权限 | 可用 |
| 真实 SRT + MP4 | 路径有效 |
| registry / runtime / workflows | 已冻结（v2.1 Adapter Ready 基线） |

## 6. 通过标准

- F1-F3：全部 PASS（或 WARN 有明确 mitigation）
- V1-V2：全部 PASS
- 任一 FAIL：记录 ISSUE_REPORT，修复后重跑；禁止绕过

## 7. 未修改范围

本计划不修改 registry、Skill、baseline、adapter；测试只产生输入/输出与日志。
