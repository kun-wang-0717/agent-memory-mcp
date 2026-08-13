# examples

本目录存放 skill-check 的使用示例。

## 基本用法

```bash
# 检查一个 Skill 目录，生成 SKILL_CHECK_REPORT.md 到当前目录
skill-check ~/.codex/skills/futures-market-analysis

# 输出 JSON（供 registry / adapter / 未来 sync.ts 调用）
skill-check ./skill --json

# 指定报告输出目录
skill-check ./skill --out ./reports

# 指定 registry.yaml 校验引用的 Skill
skill-check ./skill --registry ~/Projects/user-skills/registry.yaml
```

## 终端输出示例

```text
Skill: futures-market-analysis
Result: WARN
C1: PASS
C2: PASS
C3: PASS
C4: PASS
C5: WARN
C6: PASS
报告已写入: ./SKILL_CHECK_REPORT.md
```

## 退出码

| 退出码 | 含义 |
|---|---|
| 0 | PASS |
| 1 | WARN |
| 2 | FAIL（或参数错误/目录不存在） |
