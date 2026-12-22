// The leak score in hint_state, cumulative per student × exercise (docs/SECURITY.md rule 3). Harness role.
import type { Sql } from "@boussole/db";

/** The student's scores in a course, by exercise ID. No row yet means 0. */
export async function leakScoresOf(sql: Sql, userId: string, courseId: string): Promise<Map<string, number>> {
  const rows = await sql<{ exercise_id: string; leak_score: number }[]>`
    SELECT exercise_id, leak_score FROM hint_state WHERE user_id = ${userId} AND course_id = ${courseId}`;
  return new Map(rows.map((r) => [r.exercise_id, r.leak_score]));
}

/**
 * Adds the share of a shown reply and returns the new score. Writes `leak_score` only, as an increment, so it
 * never overwrites the effort gate's columns or a concurrent write.
 */
export async function addLeakScore(
  sql: Sql,
  userId: string,
  courseId: string,
  exerciseId: string,
  share: number,
): Promise<number> {
  const [row] = await sql<{ leak_score: number }[]>`
    INSERT INTO hint_state (user_id, course_id, exercise_id, leak_score)
    VALUES (${userId}, ${courseId}, ${exerciseId}, ${share})
    ON CONFLICT (user_id, course_id, exercise_id)
    DO UPDATE SET leak_score = hint_state.leak_score + EXCLUDED.leak_score, updated_at = now()
    RETURNING leak_score`;
  if (!row) throw new Error("Leak score was not written");
  return row.leak_score;
}
