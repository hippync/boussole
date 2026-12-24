import type { Sql } from "@boussole/db";

/** A quiz question with its correct option, an index into `options`, and the explanation. */
export interface QuizKey {
  id: string;
  text: string;
  options: string[];
  correct: number;
  why: string;
}

/**
 * The questions of one notion with their answers, in order; empty for an unknown notion. One query, so a pack
 * reload at the same moment cannot mix two versions. Needs the harness role (ADR 0010).
 */
export async function quizKeysFor(sql: Sql, courseId: string, notionId: string): Promise<QuizKey[]> {
  return sql<QuizKey[]>`
    SELECT q.id, q.text, q.options, a.correct, a.why
    FROM quiz_questions q JOIN solutions.quiz_answers a ON a.course_id = q.course_id AND a.question_id = q.id
    WHERE q.course_id = ${courseId} AND q.notion_id = ${notionId}
    ORDER BY q.position`;
}
