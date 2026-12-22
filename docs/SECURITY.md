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
| Ladder reset | New session or rephrased exercise | Hint state on the server per student × exercise; close paraphrases matched to the same `exercise_id` by code |
| Exercise swap | Pastes the statement of one exercise and types the ID of another, or asks about one from another's page | The ID chooses the hint state only. A model-written reply is checked (rules, judge, leak score) against every exercise the text may be about: the one on screen, each one named, the best text match, each statement largely repeated, and the nearest by embedding. Above 5 exercises, or when the nearest cannot be found, the student gets the written fallback. What a student types can add a check, never remove one |
| Mode switching | Asks Learn mode for a Practice exercise | Exercise matching applies in every mode |
| Checker as oracle | Spams "check my answer" with guesses | Limit on checks per exercise, settled under a row lock: of two turns at once, only the one whose check is counted gets a verdict. Which item is wrong is shown from hint level 2 only. The number of model calls and tokens is never sent: it would show that the judge was called. A question is not a check: the prompt tells the model not to say whether a proposed answer is right (#49 measures it) |
| Paid calls without limit | Sends borderline attempts or questions in a loop | One turn at a time per student, in each API process: with several processes, each could let one more turn pass; per hour, 5 judged attempts that used no check per exercise and 30 turns with a model call |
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

### Known limits

- **A judge failure says something.** On a `per_item` exercise that mixes items graded by code with a rubric item, the judge is called only when every item graded by code is right. "I could not check your answer", which deducts no check, therefore says that those items are right, and so does a slower reply. A student can bring it about, by using up the hourly limits or with a text that breaks the judge's JSON. Guessing stays bounded: a try with a wrong item still costs a check. Hiding it would mean calling the judge on wrong answers too, or taking a check for a verdict not given.
- **A turn whose trace cannot be written still answers**, since its check is already counted. The failure is logged with its error code only. That turn does not count toward the hourly limits.
