# Architecture

## Principles

1. **A workflow, not an agent.** Code decides the steps; the LLM writes language. Every turn is predictable and testable. (ADR 0002)
2. **The LLM writes content when the course pack is built; code serves it at run time.** Hints, feedback, visuals and answer keys are written once, checked, approved by the prof, and served from the database. (ADR 0007)
3. **Cheapest path first:** code, then cache, then the LLM, only for what nothing cheaper can handle. (ADR 0007)
4. **Safety in code, not in prompts.** The effort gate runs before the model writes; the validator runs after it; only code reads the answers store, and only the judge is sent an answer key. (ADRs 0005, 0006, 0010)

## Two times: authoring and run time

```
AUTHORING TIME (once per chapter, LLM allowed, prof approves)
  course material ──► chunks by notion ──► notion map + misconceptions
                                      ├──► written hints (levels 1–3) per exercise
                                      ├──► feedback per misconception
                                      ├──► answer keys + check types (hidden store)
                                      ├──► visual template JSON per notion
                                      └──► mastery quiz per notion
                 prof review screen ──► approve / correct ──► database

RUN TIME (every student action, code first)
  student action ──► code (0 tokens) ──► cache ──► LLM (only the unexpected) ──► validator
```

## The student turn

What happens when a student submits an attempt in Practice mode. Steps marked **code** make no model call.

1. **Input guard** (code): strips personal info, flags prompt injection patterns, matches pasted text against the prof's list of graded work.
2. **Context from the UI** (code): the screen already knows the course, notion, exercise and action (submit attempt, ask a hint, ask a question). No intent classifier. Today a question or a hint request is placed by word rules only: the exercise it names or whose statement it closely repeats, else the one on screen. The LLM router that ADR 0007 allows as a fallback is not built. An attempt is always graded for the exercise it was sent to. (ADR 0007)
3. **Attempt quality check** (code): empty, too short, "je sais pas", or too similar to the exercise prompt does not count as an attempt. Borderline cases go to the judge.
4. **Answer check** (code): graded by the exercise's `check_type` (`exact`, `set`, `ordered_list`, `numeric`, `json_schema`, `per_item`). Only `rubric` exercises, and the rubric items of a `per_item` one, go to the judge. (ADR 0009) When the key is an order of single letters and the text holds letters but no order the code can read, nothing is counted and a fixed text asks the student to write the letters alone.
5. **Effort gate** (code): from the stored hint ladder and the attempt result, decides the allowed hint level (0 to 3). Hint 3 is a worked example on a *variant*, never the exercise itself. (ADR 0005)
6. **Diagnosis** (code first): the wrong answer is matched against known misconception patterns. Match: the prewritten feedback for that misconception is used. No match: the LLM diagnoses, and can search the course passages.
7. **Reply assembly:** the written hint for the allowed level comes from the database. In the pilot, code builds the reply to a known misconception, a right answer or a hint request; the LLM writes the diagnosis of an unknown mistake and the answer to a question (ADR 0026, which narrows the hybrid hints of ADR 0008). Retrieval (`search_notes`) runs only when the LLM calls it; no passage is put in the prompt in advance.
8. **Validator** (code, then a small judge on free text): JSON schema; cited chunk IDs are among those students can see for the course and notion; the written hint is present and nothing beyond its level is added; no complete solution (rules look for the key values of every exercise of the course; the judge gets the keys of those the text may be about); cumulative leak score of every exercise of the course. Not built yet: checking that the cited chunks support the claims, and that the math holds. Fail: regenerate once, then a safe fallback built by code from the written hint (a fixed question at level 0), and flag for review. (ADR 0006)
9. **Trace** (code): steps, chunks, prompt version, model, verdicts, tokens, and whether the turn used zero LLM calls.
10. **Misconception tag:** known patterns are tagged by rule, during the turn. Planned (Phase 6): the LLM tags the rest in a batch, and the tags feed the weekly summary for the prof.

A turn where the attempt is right, or wrong in a known way, is served without generation. The pilot measures the share of turns with zero LLM calls.

### Cost funnel

| Layer | Handles | Cost |
| --- | --- | --- |
| Code | UI context, quiz grading, attempt quality, answer check, effort gate, known misconceptions, written hints, validator's code checks | 0 tokens |
| Cache | Bedrock prompt caching (system prompt first, then the exercise, variable part last). Later: validated replies keyed by (exercise, normalized wrong answer) | Almost free |
| LLM | Diagnosis of unknown wrong answers, answers to free-text questions | Paid, small prompts |
| Judge | Rubric exercises, borderline attempts, validator checks on every model-written reply; skipped for code-built replies | Paid, small model |

Conversation history is never replayed whole: the prompt gets a short state summary built from the database (attempts, hint level, misconceptions seen).

### Reading the course

`GET /course`, `GET /notions/:id` and `GET /exercises/:id` give the screens the course content; `packages/api-types` holds their JSON types, shared with the web app. Reading changes nothing: no hint state, no trace, no model call. The unlocked hints come from the harness (`Tutor.ladder`), which never reads a locked one. Passages and notions are in the order of the pack files; a database loaded before migration 0010 gets it on the next `pnpm pack:load`.

## The mastery quiz

Graded by code, zero tokens (ADR 0012). `packages/harness/src/checks/quiz.ts` holds all of it.

- `GET /quizzes/:notionId` gives the questions and options, read with the app role, which cannot reach the answers.
- `POST /quizzes/:notionId/submissions` takes one answer per question, an option or "Je ne sais pas", and is the only way to the correction. A question missing, unknown or repeated refuses the whole submission, with nothing saved.
- `GET /quizzes` gives each notion's status: not taken, not mastered, mastered (every question right).

Every submission is one row of `quiz_submissions`. A student's first one on a notion is the pilot's measure, since later ones come after the correction; the latest gives the status. Each row keeps the question and option texts and points at no notion or question, so a pack reload changes neither results nor status, even when a question changes. Do not reload a pack while someone is taking a quiz: if only the wording or the option order changed, their answer is graded on the new version.

## Course pack and chunking

Built once per chapter, at authoring time. In the shed, by a script plus manual review.

**Chunking rules**

1. Cut on meaning, not length: one chunk is one teaching move, of one of ten chunk types (glossary, ADR 0025). Split further only above about 400 tokens.
2. Never split a code block, an equation or a table. Equations stay in LaTeX. One exception: the misconceptions table is cut by row, one pitfall per misconception, and each row keeps the table header.
3. Every chunk carries: course, notion ID, type, `source`, section, linked misconception. Prerequisites are on the notion.
4. Embed each chunk with a short path header (course title, then notion title) so code-only chunks stay findable.
5. Answers, written hints and feedback go to stores the student-facing retriever cannot reach. Hints are served at the level the effort gate allows, feedback by the diagnosis; answers are read only by the answer checker and the validator.

**Who tags (after the shed):** the LLM proposes notion tags, hints, feedback and visuals; the prof confirms or corrects them in a review screen. An ingestion check flags solution-like content hidden in visible notes. In the shed, the pack loader refuses a chunk that repeats a written hint or a feedback text.

## Visuals: portable templates

Boussole never draws a visual from scratch. Each notion is matched to a template shaped by the *form* of the knowledge, then filled with JSON from the course pack. That makes visuals portable across courses. (ADR 0011)

| Template | Form of knowledge | Agents course (pilot) | Another course |
| --- | --- | --- | --- |
| Step stack | A sequence that grows or unwinds | Messages in the agent loop | Call stack in recursion |
| Gauge | A quantity against a limit | Context window budget | Beam load vs capacity |
| Answer vs expected | A structured answer to compare | Tool call vs JSON schema | Units in an equation |
| Flow | Connected components | Harness, model, tools | Circuit; software architecture |
| Tree | A hierarchy | Choosing RAG passages | Binary tree; decision tree |
| Curve with slider | A relation between two variables | Position in context vs recall | Transfer function |

The shed ships the first three. Rules:

1. At authoring time, the LLM picks a template and fills its JSON. It never writes code or drawings.
2. Every authored visual declares `min_hint_level` and `chunk_ids`. The pack loader checks the JSON against the template schema and that the listed chunks exist; that every label comes from them is reviewed by hand in the shed. (ADR 0021)
3. The prof approves. No template fits: show the figure from the source, with its page.
4. The effort gate shows a visual only once its `min_hint_level` is unlocked ("Answer vs expected" is 2). The pack loader rejects a notion visual that contains a value from that notion's exercises.

After the shed (ADR 0021): code computes the data of algorithm, function and model visuals, and the LLM only labels them; `steps` shows any template as an ordered list of frames; a misconception's feedback may name an approved visual, chosen by lookup. Before scaling: take about 20 notions from three engineering courses and count how many fit the six templates. A new template is added only for notions with no fitting form.

## Sources: autonomous mode and prof alignment

The tutor sees notions, not PDFs. Each notion carries its sources and a source label. (ADR 0013)

| Source label | Comes from | Visible to |
| --- | --- | --- |
| `prof` | The prof's notes | Students of that course |
| `hors_cours` | Prebuilt index of openly licensed sources | Everyone |
| `perso` | Documents the student uploads | That student only (not built yet: no student or tool gets these chunks) |

**Autonomous mode** (the shed): notion map seeded from a public outline or written by hand; content from a prebuilt open-source index, not live web search; every claim cites a passage; the student approves the notion map.

**When the prof's notes arrive** (after the shed): align, don't restart.

| Case | What Boussole does |
| --- | --- |
| Same content | Source becomes `prof`; mastery is kept |
| Different notation | A short bridge quiz in the prof's notation |
| Contradiction | The prof wins, and Boussole tells the student |

## Tech stack

```
React (student screens in Phase 5; teacher view later)
        │
Node/TS API (Hono) ── auth; course_id and role from the session only
        │
packages/harness  ← the product
  ├─ guard, ui-context, attempt-quality, answer-check   (code)
  ├─ effort gate                                        (code)
  ├─ diagnosis: misconception patterns → feedback       (code first)
  ├─ loop: pi-agent-core, tools = search_notes, check_math
  ├─ validator: code checks → small judge on free text
  └─ tagger (async, Phase 6)
        │
pi-ai → Bedrock (ca-central-1), no routing in the shed; the judge has its own model ID
        │
Postgres + pgvector
  ├─ public schema: notions, chunks (+ source), exercises, quiz, quiz submissions, student state, traces
  └─ solutions schema: answer keys, written hints, feedback, quiz answers (harness-only role)

Python worker (after the shed): PDF ingestion, SymPy
Evals: golden set → same API as students, in CI
```

- **TypeScript** for app and harness, because Pi is a TypeScript library. (ADRs 0003, 0004)
- **One datastore:** Postgres with pgvector for vectors, state and traces. The `solutions` schema is reachable only through a database role used by the answer checker (quiz grading included), the diagnosis, the validator and the code that serves the hint the gate allows. (ADRs 0010, 0015)
- **Evals call the same API as students**, so CI tests the real path. (ADR 0019)

## Proposed repo layout

```
apps/web            React screens
apps/api            Hono API
packages/harness    gate/ validator/ checks/ diagnosis/ loop/ tagger/
packages/course-pack  schemas (notion, chunk, exercise, hint, feedback, quiz, template)
packages/api-types  types of the API's JSON, shared with apps/web
packages/templates  StepStack, Gauge, AnswerVsExpected
scripts/            authoring scripts (chunk, load pack)
db/migrations       public + solutions schemas
evals/              golden cases, runner, reports
course-packs/       content per course; solutions/ never indexed
docs/               this documentation
```

## Deployment

One codebase, two configurations behind the same interfaces (`ModelProvider`, `VectorStore`, `DocStore`). Only `ModelProvider` exists today, and nothing uses S3 yet. (ADR 0014)

| Mode | Model | Data | For |
| --- | --- | --- | --- |
| AWS (shed) | Bedrock, Canada region | Postgres with pgvector, S3 | Notes that can be hosted |
| Local (later) | Served on a school or prof server | Local Postgres with pgvector | Profs requiring strict confidentiality |

Answers and graded content never reach a student's device: local mode means a school server, not the student's laptop.
