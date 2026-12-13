# 0007. The LLM writes content when the course pack is built; code serves it at run time

Status: accepted (December 2026)

## Context

Most of what a student turn needs is known before the student arrives: answers, hints, common misconceptions, visuals. Generating them on every turn costs tokens, adds latency and adds leak risk.

## Decision

Content is generated once at authoring time, checked, approved by the prof and stored. At run time, each turn goes through the cheapest layer that works: code, then cache, then the LLM for what nothing cheaper can handle. UI context replaces an intent classifier; the LLM router is only a fallback for free text.

## Why

- Safety: approved content can't leak.
- Testability: most of the turn is deterministic.
- Cost and latency: fewer and smaller model calls.
- The pilot can measure the share of turns with zero LLM calls.

## Alternatives considered

- Generate everything per turn: simplest to build, most expensive and least predictable.
- No LLM at all: can't handle unknown mistakes or free-text questions.

## Consequences

Authoring takes effort: about 3 written hints per exercise plus feedback per misconception, reviewed by the prof.
