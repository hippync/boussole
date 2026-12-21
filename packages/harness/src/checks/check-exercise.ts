// The answer check of the student turn (docs/ARCHITECTURE.md, step 4), against the database.
import type { AnswerVsExpected } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";
import { answerKeyFor } from "../solutions/answer-key.ts";
import { type ItemResult, checkAnswer } from "./answer-check.ts";
import type { AttemptQuality } from "./attempt-quality.ts";
import { buildAnswerVsExpected } from "./answer-vs-expected.ts";

/** `courseId` and `userId` come from the session, never from the request body. */
export interface ExerciseRef {
  courseId: string;
  exerciseId: string;
  userId: string;
}

/** `check` is what the effort gate takes. Never the key: see `AnswerCheck` for who may show `items`. */
export type ExerciseCheck =
  | { check: "correct" | "wrong"; items?: ItemResult[] }
  | { check: "not_checked"; reason: "not_real" | "no_checks_left" | "needs_judge"; items?: ItemResult[] };

/**
 * Grades a real attempt with the exercise's key (docs/SECURITY.md: checker as oracle). A borderline attempt
 * counts as not real until the judge (#47). Not real, or no check left: the key is not read. Reads
 * `checks_used` but does not count the check: the effort gate does. `sql` uses the harness role.
 */
export async function checkExerciseAttempt(
  sql: Sql,
  { courseId, exerciseId, userId }: ExerciseRef,
  attempt: string,
  quality: AttemptQuality,
): Promise<ExerciseCheck> {
  if (quality.outcome !== "real") return { check: "not_checked", reason: "not_real" };

  const [exercise] = await sql<{ max_checks: number; checks_used: number }[]>`
    SELECT e.max_checks, COALESCE(h.checks_used, 0) AS checks_used
    FROM exercises e LEFT JOIN hint_state h
      ON h.course_id = e.course_id AND h.exercise_id = e.id AND h.user_id = ${userId}
    WHERE e.course_id = ${courseId} AND e.id = ${exerciseId}`;
  if (!exercise) throw new Error(`No exercise ${exerciseId} in this course`);
  if (exercise.checks_used >= exercise.max_checks) return { check: "not_checked", reason: "no_checks_left" };

  const result = checkAnswer(await answerKeyFor(sql, courseId, exerciseId), attempt);
  const items = result.items ? { items: result.items } : {};
  if (result.outcome === "needs_judge") return { check: "not_checked", reason: "needs_judge", ...items };
  return { check: result.outcome, ...items };
}

/** "Answer vs expected" once the effort gate allows hint level 2 (ADR 0023). Below it, the key is not read. */
export async function answerVsExpectedFor(
  sql: Sql,
  { courseId, exerciseId }: Omit<ExerciseRef, "userId">,
  attempt: string,
  allowedHintLevel: number,
): Promise<AnswerVsExpected | null> {
  if (allowedHintLevel < 2) return null;
  return buildAnswerVsExpected(await answerKeyFor(sql, courseId, exerciseId), attempt, allowedHintLevel);
}
