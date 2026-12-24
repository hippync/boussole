# 0027. A failed quiz sends the student back to the notion, and locks nothing

Status: accepted (December 2026). Softens ADR 0012.

## Context

ADR 0012 says that a failed notion is repaired before the next one builds on it. Read strictly, the next notion stays closed until every question is right. The quiz has about 3 questions, so one slip would block a student.

## Decision

1. After a quiz that is not mastered, the screen sends the student back to the notion first.
2. The next notion stays reachable, from the result and from everywhere else. No notion, exercise or quiz is ever locked by a quiz result.
3. The status "not mastered" stays visible on the course list until a later quiz is mastered.

The rest of ADR 0012 stands: the quiz measures, exercises teach.

## Why

- A measure of 3 questions is too coarse to close a door.
- A blocked student leaves; one who moves on can still come back.

## Alternatives considered

- Lock the next notion until the quiz is mastered: students would retake the quiz with the correction in mind, which measures nothing.
- Treat both results alike: the student would not know that something needs repair.

## Consequences

- A student can build on a notion that is not solid. The pilot can see it: every submission is saved with its date.
- The effort gate is unchanged: it locks hints, never notions.
