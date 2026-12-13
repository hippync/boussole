# 0020. French for students and prompts; English for code and docs

Status: accepted (December 2026)

## Context

Students are francophone; developer tooling and libraries are English.

## Decision

Screens, course content, hints, feedback and agent prompts in French, technical terms in English. Code, docs and ADRs in English.

## Why

- Students learn in their language.
- French prompts match the French content and output.
- English code and docs match the ecosystem.

## Alternatives considered

- All French: harder to share the code and docs.
- English prompts: risk of English replies to French students.

## Consequences

Prompts are kept short to limit tokens.
