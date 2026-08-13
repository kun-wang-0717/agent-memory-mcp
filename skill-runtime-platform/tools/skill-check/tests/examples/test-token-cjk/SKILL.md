---
name: test-token-cjk
description: 中文加权 token 估算测试夹具，用于验证 cjk-weighted 模式的中文字符权重。
---

# 测试中文加权估算

## Purpose

验证 cjk-weighted 模式下中文字符按 1.8、英文与数字按 0.25、符号按 0.1 的权重规则计算。本文件以中文字符为主，auto 模式应自动选择 cjk-weighted。

## Workflow

1. 运行 skill-check --token-mode cjk-weighted。
2. 核对估算结果与权重公式一致。
3. 核对 estimation_method 为 cjk-weighted。

## Constraints

本夹具包含大量中文字符与少量英文和标点符号。
