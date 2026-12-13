# 0003. Pi runs the loop; the pedagogy lives in our harness

Status: accepted (December 2026)

## Context

Pi (`pi-agent-core`, `pi-ai`) is a minimal TypeScript agent library with access to many model providers.

## Decision

Pi runs the generation loop and the two allowed tools. Guard, checks, effort gate, diagnosis, validator and tagger live in `packages/harness`, behind our own interfaces.

## Why

- Pi is small and readable, and `pi-ai` gives provider choice (Bedrock now, a local model later).
- Keeping the pedagogy outside Pi means we can replace the loop library without touching the product.

## Alternatives considered

- Claude Code as the runtime: it is a developer tool, not a product runtime.
- A heavier agent framework: more abstraction than a fixed workflow needs.

## Consequences

Claude Code is used to build Boussole, not to run it.
