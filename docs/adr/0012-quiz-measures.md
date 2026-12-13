# 0012. The mastery quiz measures; exercises teach

Status: accepted (December 2026)

## Context

Multiple-choice questions teach little, but they measure mastery cheaply.

## Decision

About 3 multiple-choice questions at the end of each notion, graded in the database, with "Je ne sais pas" kept apart so a guess never counts as knowing. Learning happens in open-answer exercises behind the gate. A failed notion is repaired before the next one builds on it.

## Why

- Zero tokens.
- Gives a per-notion mastery measure for the pilot.

## Alternatives considered

- A/B check questions as the main activity: students don't learn from them.
- No quiz: no mastery signal.

## Consequences

The A/B check on notion pages stays as a quick self-check and is never counted.
