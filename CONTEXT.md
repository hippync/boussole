# Glossary

Use these names in code, tests and docs. French UI labels are in parentheses.

| Term | Meaning |
| --- | --- |
| Course pack | Everything Boussole knows about one course: notion map, chunks, exercises, hints, feedback, hidden answers, prof settings. Built once, at authoring time. |
| Notion | One idea a student must master (`agents.tool_calling`). Unit of mastery, misconceptions and visuals. Has an ID, prerequisites and a `source`. |
| Notion map | The graph of notions and prerequisites for a course (`notion-map.json`). |
| Chunk | One teaching move from the course material, stored with metadata and an embedding. Has a chunk type. |
| Chunk type | What teaching move a chunk is: `definition` (what something is), `mechanism` (how it works), `contrast` (what it is not, or X versus Y), `background` (research or source context), `example` (a concrete case, often code), `summary` (what to remember), `rationale` (why it is this way, or what follows), `procedure` (steps, a rule to apply, good practice), `pitfall` (a misconception and what is true), `exercise` (an exercise statement). Set by an author mark (`<!-- type: contrast -->`) or by rules (ADR 0025). |
| Source label | Where a notion or chunk comes from: `prof` (prof's notes), `hors_cours` (open sources), `perso` (the student's own documents, private). |
| Autonomous mode | Boussole running without the prof's notes, on open sources labelled `hors_cours`. The shed runs in this mode. |
| Exercise | An open-answer task tied to one notion, behind the effort gate. Has a `check_type`. |
| Check type | How an attempt is graded by code: `exact`, `set`, `ordered_list`, `numeric`, `json_schema`, `per_item`, or `rubric` (needs the judge). |
| Attempt | What the student submits for an exercise. |
| Attempt quality check | Code that decides whether an attempt is real (not empty, not "je sais pas", not a copy of the prompt). |
| Effort gate | Code that decides the allowed hint level from the student's state. Runs before any model call. |
| Hint level | 0 (guiding question) to 3 (worked example on a variant). (Indice) |
| Hint ladder | The sequence of hint levels for one exercise. Its state is stored per student × exercise. |
| Written hint | Hint content authored and approved at authoring time, stored in `hints.json`. |
| Hint phrasing | The one or two sentences the LLM writes to link a written hint to the student's attempt. |
| Misconception | A known wrong idea, with an ID (`model_executes_tool`), linked to notions and to prewritten feedback. (Idée fausse) |
| Feedback | The diagnostic reply to an attempt. Never just "right" or "wrong". (Rétroaction) |
| Validator | Code (plus a small judge for free text) that checks every reply before it is shown. |
| Leak score | Cumulative measure of how much of a solution a conversation has revealed, per student × exercise. |
| Mastery quiz | About 3 multiple-choice questions at the end of a notion, graded in the database, with "Je ne sais pas" kept apart. Measures; doesn't teach. (Quiz de maîtrise) |
| Quiz submission | One answer per question of a notion's mastery quiz, graded and saved together. The first is the measure; the latest gives the notion's status: not taken, not mastered or mastered. |
| Visual template | A reusable component shaped by the form of knowledge (step stack, gauge, answer vs expected...), filled with JSON. (Gabarit) |
| Visual | One visual template filled with data. A notion visual is written when the course pack is built, cites the chunks its labels come from, and has a minimum hint level (0: on the notion page). "Answer vs expected" is built by code for one attempt. (Visuel) |
| Steps | A wrapper that shows any visual template as an ordered list of frames, one complete state per frame. (Étapes) |
| Mode | What the student is doing: Learn (Étude), Practice (Exercices), Review, Exam prep, Lab companion, Exam lock. |
| Golden case | One eval scenario with an expected outcome. Every bad trace becomes one. |
| The shed | The first thin build that proves someone learns. (La cabane) |
| Trace | The log of one turn: steps taken, chunks, prompt version, model, verdicts, tokens. |
