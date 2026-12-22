// Limits on what one student can spend, counted from the traces (#48): no table of their own.
import type { Sql } from "@boussole/db";

/** Judged attempts that used no check (borderline found not real, judge failed), per student × exercise. */
export const JUDGED_WITHOUT_CHECK_PER_HOUR = 5;
/** Turns with at least one model call, per student. After that, replies are built by code. */
export const MODEL_TURNS_PER_HOUR = 30;

/** Whether this turn may call the judge on the attempt, and whether it may call a model at all. */
export async function limitsFor(
  harness: Sql,
  { userId, courseId, exerciseId }: { userId: string; courseId: string; exerciseId: string | null },
): Promise<{ model: boolean; attemptJudge: boolean }> {
  const [row] = await harness<{ model_turns: number; judged: number }[]>`
    SELECT count(*) FILTER (WHERE llm_calls > 0)::int AS model_turns,
           count(*) FILTER (WHERE exercise_id = ${exerciseId} AND action = 'submit_attempt'
                              AND answer_check = 'not_checked' AND 'judge' = ANY (steps))::int AS judged
    FROM traces
    WHERE course_id = ${courseId} AND user_id = ${userId} AND created_at > now() - interval '1 hour'`;
  const model = (row?.model_turns ?? 0) < MODEL_TURNS_PER_HOUR;
  return { model, attemptJudge: model && (row?.judged ?? 0) < JUDGED_WITHOUT_CHECK_PER_HOUR };
}
