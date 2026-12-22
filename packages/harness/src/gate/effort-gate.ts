import type { AttemptQuality } from "../checks/attempt-quality.ts";

/** The effort gate (ADR 0005): decides the allowed hint level. Pure: no model call, no database call. */

/** Prof settings, constants for the shed (docs/PRODUCT.md). Checks per exercise come from `exercises.max_checks`. */
export const DEFAULT_HINT_CEILING = 3;
export const DEFAULT_MIN_HINT_DELAY_MS = 60_000;

export type HintLevel = 0 | 1 | 2 | 3;

/** Level 3 is a worked example on a variant. No kind exists for the exercise's own solution. */
const HINT_KINDS = {
  0: "guiding_question",
  1: "written_hint",
  2: "written_hint",
  3: "variant_example",
} as const satisfies Record<HintLevel, string>;
export type HintKind = (typeof HINT_KINDS)[HintLevel];

/** The columns of `hint_state` the gate reads and writes. */
export interface HintState {
  hint_level: number;
  attempts: number;
  checks_used: number;
  last_hint_at: Date | null;
}

export interface Attempt {
  /** Only `real` counts: a borderline attempt the judge did not decide is treated as not real. */
  quality: AttemptQuality;
  /** `not_checked`: not real, no check left, or the judge failed. */
  check: "correct" | "wrong" | "not_checked";
}

export interface GateSettings {
  hint_ceiling: number;
  min_hint_delay_ms: number;
  max_checks: number;
}

export interface GateInput<V extends { min_hint_level: number }> {
  state: HintState;
  /** null when the student sent no attempt: a hint request, a question, a new session. */
  attempt: Attempt | null;
  visuals: V[];
  now: Date;
  settings: GateSettings;
}

export interface GateResult<V> {
  allowed_hint_level: HintLevel;
  hint_kind: HintKind;
  /** The state to store. */
  state: HintState;
  unlocked_visuals: V[];
}

export function effortGate<V extends { min_hint_level: number }>(input: GateInput<V>): GateResult<V> {
  const { settings } = input;
  const state = nextState(input);
  // The stored level is kept when the ceiling is lower, so raising the ceiling again gives it back.
  const level = Math.min(state.hint_level, settings.hint_ceiling) as HintLevel;
  return {
    allowed_hint_level: level,
    hint_kind: HINT_KINDS[level],
    state,
    unlocked_visuals: input.visuals.filter((v) => v.min_hint_level <= level),
  };
}

function nextState({ state, attempt, now, settings }: GateInput<{ min_hint_level: number }>): HintState {
  if (attempt?.quality.outcome !== "real") return state;

  const checked = attempt.check !== "not_checked" && state.checks_used < settings.max_checks;
  const delayPassed =
    state.last_hint_at === null || now.getTime() - state.last_hint_at.getTime() >= settings.min_hint_delay_ms;
  const climbs =
    checked && attempt.check === "wrong" && delayPassed && state.hint_level < settings.hint_ceiling;

  return {
    hint_level: state.hint_level + (climbs ? 1 : 0),
    attempts: state.attempts + 1,
    checks_used: state.checks_used + (checked ? 1 : 0),
    last_hint_at: climbs ? now : state.last_hint_at,
  };
}
