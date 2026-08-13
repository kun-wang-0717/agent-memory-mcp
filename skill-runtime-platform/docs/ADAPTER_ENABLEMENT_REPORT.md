# ADAPTER_ENABLEMENT_REPORT

## 1. 启用时间
2026-08-06

## 2. 18 个 Adapter 列表
adapters/usr-fin-data-validation.yaml, adapters/usr-fin-report-writing.yaml, adapters/usr-fin-futures-market-analysis.yaml, adapters/usr-fin-hot-commodity-hunter.yaml, adapters/usr-fin-commodity-panorama.yaml, adapters/usr-fin-etf-analyst.yaml, adapters/usr-fin-macro-interpretation.yaml, adapters/usr-fin-ftshare-usage.yaml, adapters/usr-fin-ict-analysis.yaml, adapters/usr-fin-trading-coach.yaml, adapters/usr-media-subtitle-processor.yaml, adapters/usr-media-final-video-checker.yaml, adapters/usr-research-crop-weather.yaml, adapters/usr-research-elnino.yaml, adapters/usr-automation-agent-browser.yaml, adapters/usr-general-summarize.yaml, adapters/usr-general-find-skills.yaml, adapters/usr-general-self-improvement.yaml

## 3. agent_type 分布
{"utility-agent": 6, "research-agent": 9, "media-agent": 2, "automation-agent": 1}

## 4. risk 分布
{"LOW": 13, "MEDIUM": 5}

## 5. validation 结果
- skill-agent-map-validator: PASS（18/18 mapping）
- adapter-check: WARN（A1/A2/A4/A5/A6 警告=0，BLOCK=0，允许 A3 MEDIUM WARN）
- baseline-guard: PASS（changes=0，registry 未变化）
- adapter 一致性（skill_id/agent_type/risk/enabled/approved）: PASS

## 6. 下一阶段建议
1. 按 ADAPTER_SMOKE_TEST_PLAN 运行首批 Agent 冒烟测试（research/utility/media）。
2. 测试通过后保持 enabled=true；失败技能回退 enabled=false + deployment_status=draft。
3. registry/baseline 保持不变；Adapter 层状态为本阶段唯一变更。