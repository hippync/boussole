import { WrittenHints } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";

/** The written hints up to `level`, lowest first: a locked hint is never read. Needs the harness role (ADR 0010). */
export async function writtenHintsUpTo(
  sql: Sql,
  courseId: string,
  exerciseId: string,
  level: number,
): Promise<{ level: number; body: string }[]> {
  const rows = await sql<{ level: number; body: string }[]>`
    SELECT level, body FROM solutions.written_hints
    WHERE course_id = ${courseId} AND exercise_id = ${exerciseId} AND level <= ${level}
    ORDER BY level`;
  return [...rows];
}

/** The three written hints of one exercise. Needs the harness role (ADR 0010). Errors never quote a hint. */
export async function writtenHintsFor(sql: Sql, courseId: string, exerciseId: string): Promise<WrittenHints> {
  const rows = await sql<{ level: number; body: string }[]>`
    SELECT level, body FROM solutions.written_hints
    WHERE course_id = ${courseId} AND exercise_id = ${exerciseId}`;
  const hints = WrittenHints.safeParse(Object.fromEntries(rows.map((r) => [String(r.level), r.body])));
  if (!hints.success) throw new Error(`Exercise ${exerciseId} does not have its three written hints`);
  return hints.data;
}
