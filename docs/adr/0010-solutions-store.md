# 0010. Answers live in a separate store, reachable only by the harness

Status: accepted (December 2026)

## Context

If a tool or route can read the answers, a student or the model will eventually surface them.

## Decision

Answer keys, written hints and feedback live in a `solutions` schema reachable only through a dedicated database role used by the answer checker, the effort gate and the validator. Files under `course-packs/*/solutions/` are never indexed.

## Why

- The guarantee is enforced by the database, not by discipline.
- Easy to test: a student-role query must fail.

## Alternatives considered

- Same tables with a visibility flag: one missing WHERE clause leaks.

## Consequences

Hints are served from this store by the gate at the allowed level only.
