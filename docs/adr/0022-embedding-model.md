# 0022. Chunks are embedded with Titan Text Embeddings V2, 1024 dimensions

Status: accepted (December 2026)

## Context

Phase 2 embeds the chunks of the pilot chapter. The content is French, the shed runs on Bedrock in `ca-central-1` (ADR 0014), and the size of the pgvector column is fixed in a migration. No document had chosen the model.

## Decision

Embed chunks and queries with Amazon Titan Text Embeddings V2 (`amazon.titan-embed-text-v2:0`) at 1024 dimensions, in `ca-central-1`, behind an embedder interface. Tests and CI use a fake embedder that returns the same vector for the same text, so `pnpm check` never calls AWS. Real embeddings are made by the loader, run by hand with AWS credentials.

## Why

- Multilingual, including French, and available in `ca-central-1` in-Region.
- One provider and one region for the model and the embeddings.
- A deterministic fake keeps CI free, fast and offline.

## Alternatives considered

- Cohere Embed Multilingual v3 on Bedrock: also multilingual at 1024 dimensions; no reason found to prefer it for one French chapter.
- A local embedding model: useful for local mode later (ADR 0014), not needed for the shed.

## Consequences

The vector column is `vector(1024)`. Changing the model means re-embedding every chunk and, if the size changes, a migration. Retrieval recall is tracked by the eval run (Phase 3), which is where a better model would show.
