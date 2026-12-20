import type { Sql } from "@boussole/db";

/** The prewritten feedback of one misconception, with the patterns that recognise it in an attempt. */
export interface MisconceptionFeedback {
  misconceptionId: string;
  feedback: string;
  patterns: string[];
}

/** Feedback of the exercise's own misconceptions, in the exercise's order. Needs the harness role (ADR 0010). */
export async function feedbackForExercise(
  sql: Sql,
  courseId: string,
  exerciseId: string,
): Promise<MisconceptionFeedback[]> {
  return sql<MisconceptionFeedback[]>`
    SELECT f.misconception_id AS "misconceptionId", f.body AS feedback, f.patterns
    FROM exercises e JOIN solutions.feedback f
      ON f.course_id = e.course_id AND f.misconception_id = ANY (e.misconceptions)
    WHERE e.course_id = ${courseId} AND e.id = ${exerciseId}
    ORDER BY array_position(e.misconceptions, f.misconception_id)`;
}
