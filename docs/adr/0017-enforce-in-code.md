# 0017. Rules are enforced by code, not repeated in prose

Status: accepted (December 2026)

## Context

Rules written in CLAUDE.md load every session and can still be ignored.

## Decision

Every invariant that code can enforce is: a Claude Code `PreToolUse` hook protects the solutions folder; dependency rules forbid importing the solutions module from the loop and the web app; database roles protect the answers; invariant tests run in CI; Zod schemas validate course content. CLAUDE.md keeps only what can't be automated.

## Why

- A violation becomes a failing build, not a hope.
- Shorter CLAUDE.md, fewer tokens every session.

## Alternatives considered

- Prose rules only.

## Consequences

Set up in Phase 1, before any harness code.
