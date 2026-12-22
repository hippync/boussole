# 0009. Attempts are graded by code according to a check type

Status: accepted (December 2026)

## Context

An LLM judge for correctness is slow, costs tokens and can disagree with itself. Many engineering exercises have a checkable answer.

## Decision

Every exercise declares a `check_type`: `exact`, `set`, `ordered_list`, `numeric` (with tolerance), `json_schema`, `per_item`, or `rubric`. Code grades all but `rubric`, which goes to the judge with a written rubric.

## Why

- Fast, consistent and testable.
- The check type forces exercise authors to make the expected answer explicit.

## Alternatives considered

- Judge for every exercise.
- Only closed exercises: would remove explanation questions, which teach well.

## Consequences

In the pilot chapter, most exercises are checkable by code; E2, E6, E8 and E9 are `rubric`, and part b of E7 is a rubric item. E2 asks for an ordered list, but students answer it in sentences, which code cannot compare with the key (changed in #48).
