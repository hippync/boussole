# 0018. Claude Code workflow: Pocock subset plus Karpathy CLAUDE.md

Status: accepted (December 2026)

## Context

Solo build, docs-first, one course, a few real students.

## Decision

Install a subset of Matt Pocock's skills (grill-with-docs, to-prd, to-issues, domain-modeling, tdd, diagnosing-bugs, code-review, git-guardrails-claude-code) and the Karpathy-inspired CLAUDE.md, with Boussole's invariants on top.

## Why

- Grilling against docs catches design gaps before code.
- TDD fits the gate and validator, which are pure logic.
- A subset keeps context small.

## Alternatives considered

- The full skill set: more context than needed.
- No workflow: drift between docs and code.

## Consequences

New decisions get an ADR before the code diverges.
