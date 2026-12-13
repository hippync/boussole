# 0014. Two deployment modes behind one interface; the shed on AWS

Status: accepted (December 2026)

## Context

Some profs require their notes to stay strictly confidential; others accept hosting.

## Decision

Common interfaces (`ModelProvider`, `VectorStore`, `DocStore`). AWS mode: Bedrock in the Canada region, Postgres with pgvector, S3. Local mode: model and index on a school or prof server. The shed uses AWS only.

## Why

- Hosted is fastest to build.
- The interfaces keep local mode possible without a rewrite.

## Alternatives considered

- Local first: slower to build, no benefit for a pilot on open sources.
- Student-laptop local mode: would put answers on student devices.

## Consequences

The same eval run will qualify local mode later.
