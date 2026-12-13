# 0013. Every notion carries a source label; autonomous mode first

Status: accepted (December 2026)

## Context

A student may want to study before the prof's notes are available, or a subject nobody teaches them.

## Decision

Every notion and chunk has `source`: `prof`, `hors_cours` or `perso`. Without prof notes, Boussole runs in autonomous mode on a prebuilt index of openly licensed sources. When prof notes arrive, notions are aligned, not rebuilt.

## Why

- The shed can run without a prof.
- Students always know where a claim comes from.
- Progress survives the arrival of prof notes.

## Alternatives considered

- Require prof notes before anything: blocks the shed.
- Live web search: uncheckable and unavailable in local mode.

## Consequences

The shed runs in autonomous mode; alignment is built later, but the field exists from day one.
