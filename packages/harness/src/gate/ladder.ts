// The hint ladder as the student left it (#80), so a reload shows the same screen. Harness role, reads only.
import type { Sql } from "@boussole/db";
import { writtenHintsUpTo } from "../solutions/hints.ts";
import {
  DEFAULT_HINT_CEILING,
  DEFAULT_MIN_HINT_DELAY_MS,
  effortGate,
  type HintLevel,
  type HintState,
} from "./effort-gate.ts";
import type { HintKey } from "./store.ts";

export interface HintLadder {
  hint_level: HintLevel;
  checks_left: number;
  max_checks: number;
  /** The unlocked hints only, lowest level first. */
  hints: { level: number; body: string }[];
}

/** With no attempt the gate never climbs: this is the level already unlocked, not the next one due. */
export async function readLadder(
  harness: Sql,
  { userId, courseId, exerciseId }: HintKey,
): Promise<HintLadder> {
  const [row] = await harness<(HintState & { max_checks: number })[]>`
    SELECT e.max_checks, COALESCE(h.hint_level, 0) AS hint_level, COALESCE(h.attempts, 0) AS attempts,
           COALESCE(h.checks_used, 0) AS checks_used, h.last_hint_at
    FROM exercises e LEFT JOIN hint_state h
      ON h.course_id = e.course_id AND h.exercise_id = e.id AND h.user_id = ${userId}
    WHERE e.course_id = ${courseId} AND e.id = ${exerciseId}`;
  if (!row) throw new Error(`No exercise ${exerciseId} in this course`);
  const { max_checks, ...state } = row;
  const { allowed_hint_level } = effortGate({
    state,
    attempt: null,
    visuals: [],
    now: new Date(),
    settings: {
      hint_ceiling: DEFAULT_HINT_CEILING,
      min_hint_delay_ms: DEFAULT_MIN_HINT_DELAY_MS,
      max_checks,
    },
  });
  return {
    hint_level: allowed_hint_level,
    checks_left: Math.max(0, max_checks - state.checks_used),
    max_checks,
    hints: await writtenHintsUpTo(harness, courseId, exerciseId, allowed_hint_level),
  };
}
