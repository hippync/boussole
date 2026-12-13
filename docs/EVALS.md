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

The same eval run will be pointed at the local deployment mode later; that is how local mode proves it is good enough.
