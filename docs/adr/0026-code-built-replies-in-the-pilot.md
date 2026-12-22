# 0026. In the pilot, code builds the reply when it knows what to say

Status: accepted (December 2026). Narrows ADR 0008 for the pilot.

## Context

ADR 0008 has the LLM write one or two sentences linking a written hint to the student's attempt. Every sentence the model writes is also read by the judge (#47), so this phrasing costs two model calls, or three on a rubric exercise. Ten golden cases allow one call at most: a known misconception, a right answer, a first hint request.

In these three cases code already has something approved to say. The misconception's feedback names the mistake, and a right answer needs no hint. A hint request has no attempt to link to: the student's text is never stored.

## Decision

1. Code builds these replies, with no model text and no judge:
   - known misconception: the prewritten feedback, then the written hint;
   - right answer: a fixed text that asks the student to explain it;
   - hint request: a fixed lead and the current written hint, or the fixed guiding question at level 0.
2. The model writes only what code cannot: the diagnosis of an unknown mistake, and the answer to a question.
3. The `phrasing` prompt stays in the loop with no caller.

## Why

- Approved text cannot leak (ADR 0007).
- Fewer calls, so more turns well under 5 s.
- The feedback already does what the phrasing was for: it addresses the mistake.

## Alternatives considered

- Keep the phrasing for known misconceptions, with a limit of two calls, or three on a rubric exercise. The reply would quote the student's own words. It costs more and is slower.
- Remove the `phrasing` prompt: it would have to be written again to be tested.

## Consequences

- The feedback does not quote the student, every right answer gets the same text, and a first hint request gets a generic question even when it holds a real one.
- The pilot cannot say whether the phrasing helps, so the "Hint quality" measure of PILOT.md rates written hints only.
- E2 is now graded by the judge (ADR 0009). The fake judge of CI refuses its right answer, so on a fake run that case is left out of the "Hint level above the gate" metric (rule in [EVALS.md](../EVALS.md#what-a-run-proves)). Until #49, nothing shows that a real judge accepts a right answer to E2.
- **How it could come back:** if students find these replies canned, call the `phrasing` prompt for known misconceptions for half of the students, raise the limit of the five `*-known-misconception` cases, and compare hint ratings and the share of students whose next attempt is right between the two halves. The trace already tells the two apart (step `generate`).
