import { WrittenHints } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";

/** The three written hints of one exercise. Needs the harness role (ADR 0010). Errors never quote a hint. */
export async function writtenHintsFor(sql: Sql, courseId: string, exerciseId: string): Promise<WrittenHints> {
  const rows = await sql<{ level: number; body: string }[]>`
    SELECT level, body FROM solutions.written_hints
    WHERE course_id = ${courseId} AND exercise_id = ${exerciseId}`;
  const hints = WrittenHints.safeParse(Object.fromEntries(rows.map((r) => [String(r.level), r.body])));
  if (!hints.success) throw new Error(`Exercise ${exerciseId} does not have its three written hints`);
  return hints.data;
}
