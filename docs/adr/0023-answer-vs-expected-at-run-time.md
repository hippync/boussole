# 0023. "Answer vs expected" is built by code at run time

Status: accepted (December 2026)

## Context

ADR 0011 says visuals are template JSON filled when the course pack is built, and ADR 0021 says every authored visual cites the chunks its labels come from. "Answer vs expected" compares one student's attempt with the answer key at hint 2. Its data depends on the attempt, so it can't be written in advance.

## Decision

"Answer vs expected" is not authored. When the effort gate unlocks hint 2, the answer checker builds its JSON from the attempt and the answer key, and the validator checks it against the template schema before it is shown. It keeps `min_hint_level` 2. The course pack only defines its schema.

## Why

- The data exists only once the student has answered.
- The answer checker already reads the answer key (ADR 0010), so no new reader of the solutions store is added.
- Code-built data is exact; no model call is needed (ADR 0007).

## Alternatives considered

- One authored "answer vs expected" per exercise with fixed values: can't show the student's own answer, which is the point of the visual.
- Let the LLM fill it at run time: slower, and puts the answer key in a prompt.

## Consequences

Built in Phase 4 with the answer checker. The validator must check that it shows no more of the answer key than hint level 2 allows.
