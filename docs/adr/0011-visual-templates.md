# 0011. Visuals come from data-filled templates

Status: accepted (December 2026)

## Context

Hand-made visuals don't transfer to another course; generated drawings can be wrong and can't be checked.

## Decision

A small library of templates shaped by the form of knowledge (step stack, gauge, answer vs expected, flow, tree, curve with slider). At authoring time the LLM picks a template and fills its JSON; the validator checks the schema and that every label comes from the chunk; the prof approves.

## Why

- Portable across courses: only the JSON changes.
- Checkable: labels are grounded like replies.

## Alternatives considered

- Hand-made visuals per course.
- LLM-generated SVG or code at run time.

## Consequences

The shed ships three templates. A notion with no fitting template shows the source figure.
