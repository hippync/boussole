# 0006. The validator runs after generation, as code

Status: accepted (December 2026)

## Context

"Don't give the answer" in a prompt guarantees nothing, and the model can write a correct solution different from the answer key.

## Decision

The model replies in JSON. The validator runs code checks first (schema, cited chunks exist, written hint present, nothing above the allowed level, n-gram overlap with the answer key, cumulative leak score, math), then a small judge only on free text. Fail: regenerate once, then a fallback built from the written hint.

## Why

- Leaks become measurable and blocking in CI.
- Code checks first means the judge runs less often.
- The fallback is always safe because written hints are approved.

## Alternatives considered

- Prompt-only rules.
- Judge on every reply: more cost for no extra safety on code-built replies.

## Consequences

Every reply carries structured fields, so prompts must ask for JSON.
