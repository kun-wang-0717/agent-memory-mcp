---
name: test-token-ascii
description: ASCII token estimation test fixture for skill-check v1.1.
---

# Test Token Ascii

## Purpose

This fixture verifies the ascii token mode of skill-check. The body is plain English text without Chinese characters, so the auto mode should select ascii as well.

## When to Use

Only used by the skill-check test suite.

## Workflow

1. Run skill-check with --token-mode ascii.
2. Verify estimated_tokens equals characters divided by four.
3. Verify estimation_method is ascii.

## Constraints

No Chinese characters in this file.
