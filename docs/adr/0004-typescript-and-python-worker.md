# 0004. TypeScript app and harness; Python worker later

Status: accepted (December 2026)

## Context

Pi is TypeScript. The best PDF parsing tools and SymPy are Python.

## Decision

React and Hono in TypeScript; harness in TypeScript. A Python worker for PDF ingestion and math checks, added after the shed.

## Why

- One language for the whole request path.
- Python only where it is clearly stronger.

## Alternatives considered

- All Python: loses Pi.
- All TypeScript: weaker PDF parsing and no SymPy equivalent.

## Consequences

The shed has no Python: one chapter is chunked by a script, and the agents chapter needs no math checks.
