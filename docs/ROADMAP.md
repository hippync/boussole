# Roadmap: from an empty repo to the pilot

Build the shed first: the thinnest slice that can prove someone learns. Everything else waits for that answer. (ADR 0016)

## The shed

| Part | Shed version |
| --- | --- |
| Course | Pilot chapter "La boucle d'agent et les appels d'outils" (French), autonomous mode, `hors_cours` sources |
| Screens | Notion pages (visual, key idea, sourced example, check), Practice with the hint ladder, mastery quiz |
| Harness | Guard, UI context, attempt quality, answer check, effort gate, misconception matching, hybrid hints, validator, traces |
| Model | One Bedrock model, no routing |
| Data | Postgres with pgvector, `solutions` schema behind its own role |
| Evals | About 30 golden cases plus unit and invariant tests, in CI |
| Students | 5 to 10 classmates, invited accounts |
| Prof view | A weekly misconception summary built from the logs, shared by hand |

**Cut until the shed works:** Learn tutor chat, Review, Exam prep, Lab companion, Exam lock; teacher-view screens; prof alignment; local mode; model routing; fine-tuning; school sign-in; reply cache; Python worker and SymPy; templates beyond the first three.

## Phases

One branch and one PR per phase. A phase is done only when its checks pass.

### Phase 1: foundations (week 1)

- Monorepo (pnpm workspaces), TypeScript strict, lint, formatting
- `pnpm check` and `pnpm evals` scripts; CI running `pnpm check`
- Enforcement from day one (ADR 0017): Claude Code hook protecting `course-packs/*/solutions/`; dependency rules (no import of the solutions module from `loop/` or `apps/web`); invariant test skeletons
- Postgres with pgvector in Docker; migrations for the public and `solutions` schemas and their database roles
- Auth for invited accounts; `course_id` and role from the session

Done when: CI is green, the dependency rule fails on a deliberate bad import, and the hook blocks a read of the solutions folder.

### Phase 2: course pack (week 1)

- Zod schemas for notion, chunk, exercise (with `check_type`), written hint, feedback, quiz question, visual template JSON (with `min_hint_level` and `chunk_ids`, ADR 0021)
- Load `notion-map.json`, chunk the chapter by notion (rules in ARCHITECTURE.md), embed, store
- Load answers, hints and feedback into the `solutions` schema
- Write the mastery quiz (3 questions per notion) and the four notion visuals (step stack for notions 2 and 3, gauge for notions 4 and 6); review them by hand. "Answer vs expected" gets its schema only: code fills it at run time from the attempt and the answer key (Phase 4)

Done when: every exercise has an answer key, a check type and three written hints; every misconception has feedback; the loader rejects invalid content, including a notion visual that reuses a value from that notion's exercises.

### Phase 3: golden set and eval runner (week 1, before the harness)

- 30 golden cases, the runner, the metric report
- The runner can fail cleanly while the harness doesn't exist yet

Done when: `pnpm evals` runs and reports every metric, even if failing.

### Phase 4: harness, test first (week 2)

Order, each with unit tests before code:

1. Attempt quality check
2. Answer checker, one function per `check_type`
3. Effort gate, including each visual's `min_hint_level`
4. Misconception matching and feedback lookup
5. Validator code checks and leak score
6. Pi loop integration (`pi-agent-core`, `pi-ai` → Bedrock), prompt for hint phrasing and diagnosis
7. Small judge for free text and rubric exercises
8. Traces, including the zero-LLM flag and tokens

Done when: unit and invariant tests pass, eval run is green on the release rules, and a turn stays under 5 s.

### Phase 5: student screens (week 3)

From [design/DESIGN-SPEC.md](../design/DESIGN-SPEC.md): notion page with the step stack, exercise, feedback and hint ladder, answer vs expected at hint 2, gauge notion, mastery quiz.

Done when: a student can go notion → exercise → hints → quiz → next notion, on desktop and phone.

### Phase 6: tagger and prof summary (week 3)

Rule-based tags for known patterns, LLM batch for the rest; a script that produces the weekly summary.

### Phase 7: dry run and pilot (weeks 3 to 6)

Dry run with one friend, fix, then the pilot. See [PILOT.md](PILOT.md).

## After the shed

In this order, if the pilot says Boussole helps: Learn tutor chat and Exam lock; teacher view (show the sketch to three profs before coding it); Python worker for ingestion; prof alignment; reply cache; local mode; more templates (Flow, then `steps`, then what the 20-notion count shows; ADR 0021).
