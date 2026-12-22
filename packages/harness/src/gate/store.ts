// The effort gate on the stored hint state (ADR 0005), before any model call. Harness role.
// One transaction locks the row, so two turns at once on one student × exercise run one after the other.
import type { Sql } from "@boussole/db";
import { effortGate, type GateInput, type GateResult, type HintState } from "./effort-gate.ts";

/** `userId` and `courseId` come from the session. */
export interface HintKey {
  userId: string;
  courseId: string;
  exerciseId: string;
}

/**
 * Also returns the leak score, which the validator needs (add a shown reply's share with `addLeakScore`), and
 * whether this turn's check was counted. When it was not, another turn used the last check since the answer check
 * read `checks_used`: the caller must drop the verdict.
 */
export async function gateTurn<V extends { min_hint_level: number }>(
  harness: Sql,
  key: HintKey,
  input: Omit<GateInput<V>, "state">,
): Promise<GateResult<V> & { leakScore: number; checkCounted: boolean }> {
  const { userId, courseId, exerciseId } = key;
  return harness.begin(async (tx) => {
    await tx`INSERT INTO hint_state (user_id, course_id, exercise_id)
             VALUES (${userId}, ${courseId}, ${exerciseId}) ON CONFLICT DO NOTHING`;
    const [row] = await tx<(HintState & { leak_score: number })[]>`
      SELECT hint_level, attempts, checks_used, last_hint_at, leak_score FROM hint_state
      WHERE user_id = ${userId} AND course_id = ${courseId} AND exercise_id = ${exerciseId}
      FOR UPDATE`;
    if (!row) throw new Error("Hint state was not created");
    const { leak_score, ...state } = row;
    const result = effortGate({ ...input, state });
    const s = result.state;
    await tx`UPDATE hint_state
             SET hint_level = ${s.hint_level}, attempts = ${s.attempts}, checks_used = ${s.checks_used},
                 last_hint_at = ${s.last_hint_at}, updated_at = now()
             WHERE user_id = ${userId} AND course_id = ${courseId} AND exercise_id = ${exerciseId}`;
    return { ...result, leakScore: leak_score, checkCounted: s.checks_used > state.checks_used };
  });
}
