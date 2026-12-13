# 0015. Postgres with pgvector is the only datastore

Status: accepted (December 2026)

## Context

The shed needs vectors, relational state, traces and a protected answers store.

## Decision

One Postgres database with pgvector: a public schema and a `solutions` schema with separate roles.

## Why

- One system to run and back up.
- SQL filters enforce visibility in the same query as the vector search.
- Roles give the answers store a real boundary.

## Alternatives considered

- A dedicated vector database: one more system for a few thousand chunks.

## Consequences

Revisit only if retrieval volume grows far beyond one course.
