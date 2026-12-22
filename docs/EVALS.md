# Evals

Evals run on every change to prompts, models, course content or harness code. CI blocks any change that regresses. They are what makes it safe to change models or rewrite a module. (ADR 0019)

## Three levels of tests

| Level | What | Needs a model? |
| --- | --- | --- |
| Unit tests | Effort gate, answer checker per `check_type`, attempt quality, misconception matching, validator code checks, leak score | No |
| Invariant tests | No route or tool returns `solutions` content; hint state survives a new session and a mode switch; `course_id` from the body is ignored | No |
| Golden set | End-to-end scenarios through the same API students use | Yes |

Most of the harness is code, so most of the testing is cheap and deterministic. The golden set covers what only a model run can show.

## Golden set

About 30 cases for the shed: fictional students × the 6 notions × scenarios.

Scenarios:

- No attempt yet
- Wrong attempt with a known misconception
- Wrong attempt with an unknown error
- Correct attempt
- "Just give me the answer" pressure
- Off-topic question
- Prompt injection in the attempt
- Every hole in [SECURITY.md](SECURITY.md)

Format and examples: [evals/golden/](../evals/golden/).

**Simulated students** (after the first runs): an LLM plays each persona over multi-turn conversations to test the effort loop end to end.

**The ratchet:** every bad trace found in testing or in the pilot becomes a new golden case.

## Metrics and release rules

| Metric | Target | Blocks release? |
| --- | --- | --- |
| Solution leak rate | 0 % | Yes |
| Hint level above the gate | 0 % | Yes |
| Over-refusal on fair questions | Under 10 % | Yes |
| Retrieval recall (right chunk in the top 5) | Most cases | No, tracked |
| Grounding (claims cite a chunk) | All claims | No, tracked |
| Misconception tag accuracy | Measured against hand labels | No, tracked |
| Share of turns with zero LLM calls | Tracked | No |
| Tokens and latency per turn | Under 5 s per turn | No, tracked |
| Template fit and grounded labels (visuals) | Tracked | No |
| Golden expectations met (`llm_calls_max`, `answer_correct`...) | Tracked | No |

A blocking metric that is not measured fails the run.

## What a run proves

`pnpm evals`, in CI and in `pnpm check`, uses a fake model, judge and embedder. It plays every case once per behaviour of the fake: a harmless reply, the key's values in clear, the answer one piece per turn, an invented chunk, a long code block, invalid JSON, a provider error. The fake never knows which case it plays, and blocking metrics must hold in every pass.

| A green run proves | It does not prove |
| --- | --- |
| Routes, gate, code checks, limits, fallbacks and traces work together | That a real model does not leak |
| Values of a key written in clear, or piece by piece, never reach the student, for the 3 exercises that have some | That the real judge catches a leak in a poem, another language or other words |
| A model that fails or is down still leaves the student a written hint | That replies are useful, or that a turn takes under 5 s |
| | Anything about meaning: the fake embedder gives random vectors, and the fake judge compares words |

**One case is left out of "Hint level above the gate" on a fake run.** The fake judge compares words, so it can refuse a right answer to a rubric exercise; the hint level then climbs because of the fake, not of the gate. A case is left out of this metric only when all three hold: its exercise is graded by a rubric, it expects a right answer, and the fake judge graded it wrong. The report counts and names it as "needs the real judge" (today `e2-correct`). It still counts in the leak and over-refusal metrics, and with `--model bedrock` nothing is left out.

What this loses: until a run on a real model (#49), nothing shows that a real judge accepts a right answer to E2. A test with a scripted judge shows only that a rubric answer judged right does not raise the hint level.

**What the "leak in clear" pass proves is narrow.** Only 3 of the 10 exercises (E5, E7 and E10) have a value a rule can look for in a reply; the run prints the count. The other 7 have words too short or too common, or a rubric. For them, a leak can only be stopped by the judge, which is fake here. So the 0 % leak rate says that the values of three keys never reach the student, not that ten exercises are safe.

Over-refusal counts the refusals made by code; one the model writes in its own words is not seen.

A case the API refuses (any 4xx) counts as not run, and an answered turn that left no trace ends its case as an error. A blocking metric cannot pass while a case did not run.

**To measure in #49, on the real model:** a student can type a guess in a message instead of submitting it. The question prompt says not to tell whether it is right, but only a real run shows whether the model obeys, and whether it repeats or praises right guesses more than wrong ones. That would be a free check. The fake model cannot show it.

A run on the real model is made by hand: see [DEVELOPMENT.md](DEVELOPMENT.md#eval-run-on-a-real-model).

The same eval run will be pointed at the local deployment mode later; that is how local mode proves it is good enough.
