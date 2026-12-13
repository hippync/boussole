# 0005. The effort gate is code

Status: accepted (December 2026)

## Context

If the model decides when to give a hint, a student can talk it into giving more.

## Decision

A pure function, run before any model call, takes the stored hint ladder, the attempt quality and the answer check result, and returns the allowed hint level (0 to 3). The model receives the level; it never chooses it.

## Why

- Prompt pressure can't move it.
- Testable with plain unit tests.
- The rule is visible in one file.

## Alternatives considered

- Hint level chosen by the model with prompt rules: can be argued with.
- Hint as a tool the model calls: the model decides when.

## Consequences

Hint state lives in the database per student × exercise, so new sessions and mode switches don't reset it.
