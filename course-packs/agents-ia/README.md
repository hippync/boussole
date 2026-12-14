# Course pack: pilot chapter "Agents IA"

The shed's only course. Written for Boussole from openly licensed and official sources, reworded, never copied. All notions are `hors_cours` (autonomous mode).

| File | Content | Who reads it |
| --- | --- | --- |
| `chapitre-pilote.md` | Objectives, 6 notions with sources, misconceptions, exercises E1 to E10 (French) | Chunked and indexed for students |
| `notion-map.json` | Notion IDs, prerequisites, misconceptions, exercises, visual template, `source` | Loader |
| `exercises.json` | Exercise ID, notion, `check_type`, linked misconceptions, max checks. No answers | Loader, UI |
| `quiz.json` | Mastery quiz: 3 questions per notion, with their options, in the order shown. No answers | Loader, UI |
| `visuals.json` | Notion visuals: step stack for notions 2 and 3, gauge for notions 4 and 6, with `min_hint_level` and `chunk_ids` | Loader, UI |
| `solutions/answers.json` | Answer keys per check type, rubrics for `rubric` items | Answer checker and validator only |
| `solutions/hints.json` | Written hints, levels 1 to 3, per exercise | Effort gate only, at the allowed level |
| `solutions/feedback.json` | Prewritten diagnostic feedback and match patterns per misconception | Diagnosis step only |
| `solutions/quiz-answers.json` | Correct option and explanation per quiz question | Quiz grading only |
| `solutions/solutions-PROF-ONLY.md` | Human-readable answer table (source of the JSON files) | The prof |

Rules:

- Nothing under `solutions/` is ever chunked, embedded or sent to a model as context. The Claude Code hook blocks reading it during development.
- Each exercise has one expected answer or an explicit rubric, so the checker and the gate can work.

To do in Phase 2:

- Prof review of hints and feedback.
