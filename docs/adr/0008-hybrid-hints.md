# 0008. Hybrid hints: written content, LLM phrasing

Status: accepted (December 2026)

## Context

Fully written hints are safe but can't refer to the student's attempt. Fully generated hints adapt but depend entirely on the validator.

## Decision

The hint content for each level is written and approved, and served by the effort gate. The LLM writes one or two sentences linking that hint to the student's attempt. The validator checks the written hint is present and nothing beyond its level was added. Unknown mistakes take the full LLM diagnosis path.

## Why

- Keeps the safety of written hints.
- Keeps a reply that feels personal, which matters for the learning gain the pilot measures.

## Alternatives considered

- Fully written hints: safest, may feel canned.
- Fully generated hints: most adaptive, highest leak risk.

## Consequences

Status: accepted, revisit after the pilot. If students rate the phrasing as useless, switch to fully written hints, which removes most generation.
