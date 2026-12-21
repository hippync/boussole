import { AnswerKey } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";

/** The hidden answer of one exercise. Needs the harness role (ADR 0010). Errors never quote the key. */
export async function answerKeyFor(sql: Sql, courseId: string, exerciseId: string): Promise<AnswerKey> {
  const [row] = await sql<{ answer: unknown }[]>`
    SELECT answer FROM solutions.answer_keys WHERE course_id = ${courseId} AND exercise_id = ${exerciseId}`;
  if (!row) throw new Error(`No answer key for exercise ${exerciseId}`);
  const key = AnswerKey.safeParse(row.answer);
  if (!key.success) throw new Error(`Invalid answer key for exercise ${exerciseId}`);
  return key.data;
}
