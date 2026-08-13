# ADAPTER_BOOTSTRAP_REPORT

- 执行时间: 2026-08-06T09:10:00Z
## 1. 18 Skill 清单
usr-fin-data-validation, usr-fin-report-writing, usr-fin-futures-market-analysis, usr-fin-hot-commodity-hunter, usr-fin-commodity-panorama, usr-fin-etf-analyst, usr-fin-macro-interpretation, usr-fin-ftshare-usage, usr-fin-ict-analysis, usr-fin-trading-coach, usr-media-subtitle-processor, usr-media-final-video-checker, usr-research-crop-weather, usr-research-elnino, usr-automation-agent-browser, usr-general-summarize, usr-general-find-skills, usr-general-self-improvement

## 2. Adapter 文件列表
adapters/usr-fin-data-validation.yaml, adapters/usr-fin-report-writing.yaml, adapters/usr-fin-futures-market-analysis.yaml, adapters/usr-fin-hot-commodity-hunter.yaml, adapters/usr-fin-commodity-panorama.yaml, adapters/usr-fin-etf-analyst.yaml, adapters/usr-fin-macro-interpretation.yaml, adapters/usr-fin-ftshare-usage.yaml, adapters/usr-fin-ict-analysis.yaml, adapters/usr-fin-trading-coach.yaml, adapters/usr-media-subtitle-processor.yaml, adapters/usr-media-final-video-checker.yaml, adapters/usr-research-crop-weather.yaml, adapters/usr-research-elnino.yaml, adapters/usr-automation-agent-browser.yaml, adapters/usr-general-summarize.yaml, adapters/usr-general-find-skills.yaml, adapters/usr-general-self-improvement.yaml
（共 18 个）

## 3. agent_type 分布
{"utility-agent": 6, "research-agent": 9, "media-agent": 2, "automation-agent": 1}

## 4. risk 分布
{"LOW": 13, "MEDIUM": 5}

## 5. validation 结果
- adapter-check: WARN（A4/A5=0，BLOCK=0，允许 A3 MEDIUM WARN）
- skill-agent-map-validator: PASS（M1-M6）
- baseline-guard: PASS（changes=0，registry 未变化）
- 分类一致性: PASS

## 6. 后续启用步骤
1. 逐个技能人工批准（approval_required）→ enabled=true + deployment_status=approved。
2. 批准后运行 adapter-check 复核（无 BLOCK）→ Agent 运行测试。
3. 保持不新增治理层；变更写入 adapter 实例并重新验证。