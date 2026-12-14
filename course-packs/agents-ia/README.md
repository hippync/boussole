# Course pack: pilot chapter "Agents IA"

The shed's only course. Written for Boussole from openly licensed and official sources, reworded, never copied. All notions are `hors_cours` (autonomous mode).

| File | Content | Who reads it |
| --- | --- | --- |
| `chapitre-pilote.md` | Objectives, 6 notions with sources, misconceptions, exercises E1 to E10 (French) | Chunked and indexed for students |
| `notion-map.json` | Notion IDs, prerequisites, misconceptions, exercises, visual template, `source` | Loader |
| `exercises.json` | Exercise ID, notion, `check_type`, linked misconceptions, max checks. No answers | Loader, UI |
| `solutions/answers.json` | Answer keys per check type, rubrics for `rubric` items | Answer checker and validator only |
| `solutions/hints.json` | Written hints, levels 1 to 3, per exercise | Effort gate only, at the allowed level |
| `solutions/feedback.json` | Prewritten diagnostic feedback and match patterns per misconception | Diagnosis step only |
| `solutions/solutions-PROF-ONLY.md` | Human-readable answer table (source of the JSON files) | The prof |

The `solutions/` files are not in the public repository. They are gitignored and kept locally; ask the maintainer for them.

Rules:

- Nothing under `solutions/` is ever chunked, embedded or sent to a model as context. The Claude Code hook blocks reading it during development.
- Each exercise has one expected answer or an explicit rubric, so the checker and the gate can work.

To do in Phase 2:

- Mastery quiz, 3 questions per notion (the quiz screen in `design/canvas/Quiz.dc.html` shows one for notion 3).
- Visual template JSON for notions 2, 3 (step stack) and 4, 6 (gauge).
- Prof review of hints and feedback.
