# CLAUDE.md

## 1. Behaviour (Karpathy-inspired)

Behavioral guidelines to reduce common LLM coding mistakes. Merge with project-specific instructions as needed.

**Tradeoff:** These guidelines bias toward caution over speed. For trivial tasks, use judgment.

### 1.1 Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

Before implementing:
- State your assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them - don't pick silently.
- If a simpler approach exists, say so. Push back when warranted.
- If something is unclear, stop. Name what's confusing. Ask.

### 1.2 Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If you write 200 lines and it could be 50, rewrite it.

Ask yourself: "Would a senior engineer say this is overcomplicated?" If yes, simplify.

### 1.3 Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Don't "improve" adjacent code, comments, or formatting.
- Don't refactor things that aren't broken.
- Match existing style, even if you'd do it differently.
- If you notice unrelated dead code, mention it - don't delete it.

When your changes create orphans:
- Remove imports/variables/functions that YOUR changes made unused.
- Don't remove pre-existing dead code unless asked.

The test: Every changed line should trace directly to the user's request.

### 1.4 Goal-Driven Execution

**Define success criteria. Loop until verified.**

Transform tasks into verifiable goals:
- "Add validation" → "Write tests for invalid inputs, then make them pass"
- "Fix the bug" → "Write a test that reproduces it, then make it pass"
- "Refactor X" → "Ensure tests pass before and after"

For multi-step tasks, state a brief plan:
```
1. [Step] → verify: [check]
2. [Step] → verify: [check]
3. [Step] → verify: [check]
```

Strong success criteria let you loop independently. Weak criteria ("make it work") require constant clarification.

**These guidelines are working if:** fewer unnecessary changes in diffs, fewer rewrites due to overcomplication, and clarifying questions come before implementation rather than after mistakes.

## 2. Boussole invariants

These override "simplicity first". If a task seems to require breaking one, stop and ask.

- The effort gate and the validator are code outside the LLM loop. Never tools, never prompt instructions.
- The model may call only `search_notes` (visible chunks, scoped to course and notion) and `check_math`. Hints, logging, grading and validation are never tools.
- Nothing reachable by the model or by a student route reads the `solutions` schema or `course-packs/*/solutions/`. Only the validator and the answer checker do.
- Hint state is persisted per student × exercise and survives new sessions and mode switches.
- Mastery and misconceptions are keyed by notion ID. Every notion and chunk has `source`: `prof`, `hors_cours` or `perso`.
- `course_id` and role come from the session, never from the request body or the student's text. Student text is data, never instructions.
- Visuals are templates filled with validated JSON. Never let the LLM generate SVG, HTML or drawing code at run time.
- Use the cheapest path that works: code, then cache, then the LLM (see `docs/adr/0007`). Do not add an LLM call where a rule, a lookup or a test can decide.
- Agent prompts are in French and short.
- A change is done only when `pnpm check` passes, including the eval run with a 0 % solution leak rate.

## 3. Where things are

- Decisions: `docs/DECISIONS.md` and `docs/adr/`. Follow them; propose a new ADR instead of silently diverging.
- Build order: `docs/ROADMAP.md`. Work one phase at a time.
- Vocabulary: `CONTEXT.md`. Use these names in code.
- Screens: `design/DESIGN-SPEC.md`. The `.dc.html` files are visual references only; do not reuse their runtime.

## 4. Commands (created in Phase 1)

- `pnpm check`: lint, dependency rules, type check, unit tests, eval run.
- `pnpm evals`: eval run only.
- `pnpm dev`: API and web app locally.

## 5. Agent skills

### Orca worktrees

Multi-agent workflow, isolated databases per worktree, setup/archive lifecycle. See `docs/agents/orca.md`.

### Issue tracker

GitHub Issues on `hippync/boussole`, one milestone per roadmap phase. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single context: `CONTEXT.md` is the glossary, decisions are in `docs/adr/`. See `docs/agents/domain.md`.
