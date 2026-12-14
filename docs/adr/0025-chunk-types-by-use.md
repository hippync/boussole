# 0025. Chunk types are chosen by what the harness does with them

Status: accepted (December 2026)

## Context

The first chunking of the pilot chapter labelled 25 of 43 chunks `definition`, because only four types existed (definition, example, pitfall, exercise). A type that covers half the chapter tells the harness nothing. Types barely change what vector search finds: the text and the path header do that, and with the filter by course and notion each search looks at about seven chunks. Types matter when code picks a chunk for a moment of the tutoring turn.

## Decision

1. Ten chunk types, each kept because a step of the turn can choose it:

   | Type | What it is | Meant for |
   | --- | --- | --- |
   | `definition` | What something is | Notion page, hint 0 |
   | `mechanism` | How it works | Hints 1 and 2 |
   | `contrast` | What it is not, or X versus Y | Diagnosis, with `pitfall` |
   | `background` | Research or source context | Citations; rarely shown alone |
   | `example` | A concrete case, often code | Hint 3 works on a variant, never the exercise |
   | `summary` | What to remember | Notion page, review |
   | `rationale` | Why it is this way, or what follows | Hints 1 and 2 |
   | `procedure` | Steps, a rule to apply, good practice | Hint 2 |
   | `pitfall` | A misconception and what is true | Diagnosis |
   | `exercise` | An exercise statement | Pinned to its exercise |

2. The author sets a type with a mark on the line above a paragraph, `<!-- type: contrast -->`, invisible once rendered. Without a mark, rules on the content and opening words decide (code or "Exemple": example; "À retenir": summary; "Pourquoi", "Conséquence": rationale; numbered steps, "Règle", "Bien": procedure; else definition). The person reviewing `chunks.json` corrects the rest.
3. The "Meant for" column is a plan for Phase 4, not a rule yet. The effort gate and diagnosis decide what they read; a type no step uses after Phase 4 is merged into another.

## Why

- Types follow uses, so labelling work buys something at run time (ADR 0007: code picks, no model call).
- Author marks are exact, free and reviewed with the chapter. Rules alone cannot tell "how it works" from "what it is".
- Rules as fallback keep an unmarked chapter usable.

## Alternatives considered

- Keep four types: half the chapter in one bucket.
- An LLM proposes types at authoring time: allowed (ADR 0007), but needs AWS, costs tokens and is less predictable than a mark the author writes once.
- A finer taxonomy (analogy, history, warning...): no step of the turn would choose between them.

## Consequences

The schema, migration 0003, the glossary and chunking rule 1 list the ten types. Retrieval quality is measured by the eval run in Phase 3; hybrid search (Postgres full text next to vectors) or a generated context sentence per chunk are added only if those numbers ask for it.
