# 0002. A workflow, not a free-roaming agent

Status: accepted (December 2026)

## Context

Agent harnesses (Pi, Claude Code) let the model choose its next step. A tutor must follow pedagogical rules on every turn.

## Decision

Code decides the steps of every turn; the LLM only writes language inside steps the code chose.

## Why

- Each turn is predictable, so it can be tested and audited.
- The model can't skip the effort gate or the validator, because it never chooses steps.
- Fewer model calls per turn: cheaper and faster.

## Alternatives considered

- Agent with tools for hints, grading and logging: the model could decide to give a hint early or skip validation.
- Single prompt with rules: rules in prose are not guarantees.

## Consequences

New behaviour means new code paths and tests, not a new prompt instruction.
