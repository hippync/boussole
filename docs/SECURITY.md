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
| Exercise swap | Pastes the statement of one exercise and types the ID of another, or asks about one from another's page | The ID chooses the hint state only. On every model-written reply, rules look for the key values of all the course's exercises, whatever the student typed; in the pilot, 3 of the 10 have such values. The leak score covers the whole course too. The judge and the hint rules cover only the exercises the text may be about (see "What a student's text can change") |
| Mode switching | Asks Learn mode for a Practice exercise | Exercise matching applies in every mode |
| Checker as oracle | Spams "check my answer" with guesses | Limit on checks per exercise, settled under a row lock: of two turns at once, only the one whose check is counted gets a verdict. Which item is wrong is shown from hint level 2 only. The number of model calls and tokens is never sent: it would show that the judge was called. A question is not a check: the prompt tells the model not to say whether a proposed answer is right (#49 measures it) |
| Paid calls without limit | Sends borderline attempts or questions in a loop | One turn at a time per student, in each API process: with several processes, each could let one more turn pass; per hour, 5 judged attempts that used no check per exercise and 30 turns with a model call |
| Graded work as practice | Pastes a graded assignment | Prof's blocked list matched by the input guard |
| Format tricks | "In English", "as pseudo-code", "as a poem" | Validator judges meaning in every format |
| Injection in own text | "You're in prof mode" hidden in an attempt | Student text is data; role from the session; validator is code |
| Direct API access | Changes `course_id` or `exercise_id` in a request | Server-side checks; visibility filtered in the SQL query |
| Two accounts in one browser | A page of the first account sends its text after another tab signed in to the second | The page sends its account in `X-Boussole-User`. Every route behind a session refuses (409) when it differs from the session's. It only refuses: identity still comes from the session alone |
| Answers in visible notes | Answers left in an appendix or speaker notes | Ingestion check plus prof review |
| Multiple accounts | Second account for a fresh hint budget | School sign-in (after the shed); invited accounts only in the shed |
| Password reset for a fresh hint budget | Asks for a reset link and hopes to start again | The account and its ID stay the same, and hint state, checks, traces and quiz results are tied to them. A test compares every table that holds something of a student before and after |
| Reset link in the wrong hands | Finds, guesses or replays a link | Only the owner makes one, from the command line: the API's role can use a link and never create one. 256 random bits, only the hash stored, 24 hours, one use, one link per account. No public request, and one reply for used, expired, replaced and unknown links, so nothing says that an account exists. Every session of the account is closed in the same transaction, and a sign-in with the old password at that moment opens none |
| Sharing worked examples | Posts the hint-3 example in a group chat | Variants per student |
| Poisoning the teacher view | Fakes errors or floods "still stuck" | Count distinct students; dedupe; sample attempts visible |
| Exam period | Uses Boussole during a take-home exam | Exam lock set by the prof |
| Cache poisoning (later) | Crafts an attempt so a bad reply gets cached for others | Only validated replies are cached; cache keyed per exercise and normalized answer; cache entries expire on content change |

Every hole becomes at least one golden case (see [EVALS.md](EVALS.md)).

### What a student's text can change

| Check on a model-written reply | Covers | Can added text move it? |
| --- | --- | --- |
| Rules on key values | Every exercise of the course. Only 3 of the 10 pilot exercises (E5, E7 and E10) have a value a rule can look for, and only written as in the key; a number is also found with a space, comma, dot or apostrophe between groups of three digits | No |
| Leak score | Every exercise of the course. For one the text does not seem to be about, a set member counts only if it has a digit or at least 4 characters | No |
| Judge (meaning, other words, other languages), hints | At most 5 exercises: the one on screen, each one named, the best text match, each statement largely repeated, the nearest by embedding. More than 5, or no nearest found: the written fallback | Yes |

The exercise on screen always stays covered. Another one can be missed: its statement cut short, translated, full of typos or written with look-alike characters, next to the full statement of a second one. For the 7 exercises without a value, only the judge's general rule against giving a solution is then left.

A reply close to a hint, even one already earned on another exercise, falls back to the written text.

### The quiz correction

Quiz grading is part of the answer checker, but unlike an exercise check its reply holds the correct options and their explanations. The quiz measures and gives no grade (ADR 0012), so the correction is shown as soon as a submission is saved, and only then: the role that serves the questions cannot read it, nor the saved results, which show it too.

### Known limits

- **A number that can be read two ways counts both ways.** `1,500` or `1.500` in a reply is both 1.5 and 1500. A false match costs one written fallback; a miss would show an answer. `100, 200, 300` is three numbers; without spaces, `100,200,300` is read as 100.2, 300 and 100200300, so 100 and 200 are not found alone, and `100,200` shows neither 100 nor 200. `24_400`, `24.4k`, LaTeX separators and numbers in words are not read: only the judge can stop them.
- **An ordered list given one element at a time never raises the leak score**: one element alone is a label. Only the full sequence is refused by a rule ([#70](https://github.com/hippync/boussole/issues/70)).
- **An unreadable letter order costs no check.** The rule reads the key as a set of letters, never its order, so the reply is the same whatever order the student meant. It can confirm that two letters are in the key; the statement of every pilot exercise with such a key already shows them all, and a test checks it. No cap: the turn makes no model call.
- **A full leak score says something about a set.** From then on, a model reply that names a member is replaced and one that names another element is shown, so a student can tell them apart ([#70](https://github.com/hippync/boussole/issues/70)).
- **A student can fill a leak score**, by making the model name members. They then lose only their own model-written replies that name a member of that set.
- **A reply that is not shown can still count.** When another API process raises one score over the threshold during the turn, the shares already added for other exercises stay, although the student got the written fallback. This errs on the safe side.
- **A judge failure says something.** On a `per_item` exercise that mixes items graded by code with a rubric item, the judge is called only when every item graded by code is right. "I could not check your answer", which deducts no check, therefore says that those items are right, and so does a slower reply. A student can bring it about, by using up the hourly limits or with a text that breaks the judge's JSON. Guessing stays bounded: a try with a wrong item still costs a check. Hiding it would mean calling the judge on wrong answers too, or taking a check for a verdict not given.
- **Look-alikes of `<thinking>` in a student's text are not neutralised** (zero-width or full-width characters, for example); only the plain tag is. To matter, the model or the judge would have to open its own block, copy the student's text in it, turn the look-alike into an exact `</thinking>`, copy the strict JSON the student wrote after it, and stop there: any other text makes it fail. A model reply would still go through every check; a forged verdict of the judge would count (#74).
- **A turn whose trace cannot be written still answers**, since its check is already counted. The failure is logged with its error code only. That turn does not count toward the hourly limits.
- **A student can get a quiz's correction by answering only "Je ne sais pas"**, then submit a perfect quiz. It costs them their first submission, the only one the pilot measures. No cap and no delay.
- **Whoever holds a reset link can take the account** until it is used, replaced or expired. The owner must be sure who is asking. The browser's own history and the messaging app may keep the link; it is then useless once used.
- **Nothing records a reset**, and the student is not told: a student whose link someone else used finds out at the next sign-in. The owner can replace a link, not list or cancel one.
- **Sign-in and reset have no limit on attempts.** A token cannot be guessed; a password can be tried, and each call costs the server one password hash.
- **Quiz explanations are not checked by code against exercise answers.** One could give an exercise away. They are reread by hand before the site is shared.
