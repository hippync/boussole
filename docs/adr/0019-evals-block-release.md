# 0019. Evals block release; leak rate must be 0 %

Status: accepted (December 2026)

## Context

A tutor that leaks answers once loses the prof's trust.

## Decision

Unit tests, invariant tests and the golden set run in CI through the same API students use. Release is blocked on any solution leak, any hint above the gate, or over-refusal above 10 %. Every bad trace becomes a golden case.

## Why

- Safe to change prompts, models and code.
- The ratchet makes the product safer with every bug found.

## Alternatives considered

- Manual spot checks only.

## Consequences

Golden cases are written before the harness (Phase 3).
