# Domain docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase. Boussole is a single context.

## Before exploring, read these

- **`CONTEXT.md`** at the repo root: the glossary. It plays the role the skills call `GLOSSARY.md`.
- **`docs/adr/`**: read the ADRs that touch the area you're about to work in. `docs/DECISIONS.md` lists them all, one line each.

## File structure

```
/
├── CONTEXT.md          ← glossary
├── docs/
│   ├── DECISIONS.md    ← one line per ADR
│   └── adr/
│       ├── 0001-students-engineering-first.md
│       └── ...
├── apps/
└── packages/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to synonyms the glossary avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`, which writes it to `CONTEXT.md`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR 0007 (authoring-time LLM, run-time code), but worth reopening because…_

A change of decision gets a new ADR that supersedes the old one, and a line in `docs/DECISIONS.md`.
