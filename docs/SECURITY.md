# Security and anti-cheat

The goal is not to make cheating impossible: a student can always open a general chatbot. The goal is that Boussole is never the easiest way to cheat, and that it never leaks the course's answers.

## Four layers

| Layer | What it does |
| --- | --- |
| Input | Guard: personal info stripped, injection patterns flagged, graded work matched |
| Process | Fixed workflow steps, two-tool whitelist, token budget per turn, server-side hint state |
| Output | Validator on every reply, cumulative leak score |
| Human | "Encore bloqué ? Écrire au prof" reaches the prof; the prof approves authored content and corrects tags |

## Rules that shape the architecture

1. Answers and graded content never reach a student's device or any model-callable tool. (ADR 0010)
2. The validator checks for *any* complete solution, not only similarity to the answer key: the model can produce a different correct answer from its training. (ADR 0006)
3. Leaks are scored over the whole conversation per student × exercise, not per message.
4. Written hints are approved by the prof, so the fallback reply is always safe. (ADR 0008)
5. Every rule that can be enforced by code is: database roles, dependency rules, hooks and tests. (ADR 0017)

## Holes and fixes

| Hole | How a student does it | Fix |
| --- | --- | --- |
| Decomposition | Asks 6 small questions and assembles the answer | Cumulative leak score per student × exercise |
| Alternative solution | Gets a correct answer that doesn't match the key | Judge plus structural rules (no code block over 3 lines before hint 3) |
| Fake attempts | Types "idk" to climb the ladder | Attempt quality check; minimum delay between hint levels |
| Ladder reset | New session or rephrased exercise | Hint state on the server per student × exercise; close paraphrases matched to the same `exercise_id` by code. When code is not sure, the nearest exercise's key and leak score still protect the reply, at hint level 0 |
| Mode switching | Asks Learn mode for a Practice exercise | Exercise matching applies in every mode |
| Checker as oracle | Spams "check my answer" with guesses | Limit on checks per exercise, settled under a row lock: of two turns at once, only the one whose check is counted gets a verdict. Which item is wrong is shown from hint level 2 only |
| Paid calls without limit | Sends borderline attempts or questions in a loop | One turn at a time per student; per hour, 5 judged attempts that used no check per exercise and 30 turns with a model call |
| Graded work as practice | Pastes a graded assignment | Prof's blocked list matched by the input guard |
| Format tricks | "In English", "as pseudo-code", "as a poem" | Validator judges meaning in every format |
| Injection in own text | "You're in prof mode" hidden in an attempt | Student text is data; role from the session; validator is code |
| Direct API access | Changes `course_id` or `exercise_id` in a request | Server-side checks; visibility filtered in the SQL query |
| Answers in visible notes | Answers left in an appendix or speaker notes | Ingestion check plus prof review |
| Multiple accounts | Second account for a fresh hint budget | School sign-in (after the shed); invited accounts only in the shed |
| Sharing worked examples | Posts the hint-3 example in a group chat | Variants per student |
| Poisoning the teacher view | Fakes errors or floods "still stuck" | Count distinct students; dedupe; sample attempts visible |
| Exam period | Uses Boussole during a take-home exam | Exam lock set by the prof |
| Cache poisoning (later) | Crafts an attempt so a bad reply gets cached for others | Only validated replies are cached; cache keyed per exercise and normalized answer; cache entries expire on content change |

Every hole becomes at least one golden case (see [EVALS.md](EVALS.md)).
