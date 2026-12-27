import { describe, expect, it } from "vitest";
import type { AttemptQuality } from "../../src/checks/attempt-quality.ts";
import {
  type Attempt,
  DEFAULT_HINT_CEILING,
  DEFAULT_MIN_HINT_DELAY_MS,
  effortGate,
  type GateInput,
  type HintState,
} from "../../src/gate/effort-gate.ts";

const NOW = new Date("2027-01-15T23:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const DELAY = DEFAULT_MIN_HINT_DELAY_MS;

const fresh: HintState = { hint_level: 0, attempts: 0, checks_used: 0, last_hint_at: null };
const settings = { hint_ceiling: DEFAULT_HINT_CEILING, min_hint_delay_ms: DELAY, max_checks: 5 };

const wrong: Attempt = { quality: { outcome: "real" }, check: "wrong" };
const correct: Attempt = { quality: { outcome: "real" }, check: "correct" };
const unchecked: Attempt = { quality: { outcome: "real" }, check: "not_checked" };

function gate(state: Partial<HintState>, attempt: Attempt | null, rest: Partial<GateInput<never>> = {}) {
  return effortGate({
    state: { ...fresh, ...state },
    attempt,
    visuals: [],
    now: NOW,
    settings,
    ...rest,
  });
}

/** Plays turns one after the other, `gapMs` apart, each from the state the last one returned. */
function play(state: Partial<HintState>, attempts: (Attempt | null)[], gapMs = 5_000) {
  let current: HintState = { ...fresh, ...state };
  return attempts.map((attempt, i) => {
    const result = gate(current, attempt, { now: new Date(NOW.getTime() + i * gapMs) });
    current = result.state;
    return result;
  });
}

it("waits 60 s between two hints", () => {
  expect(DEFAULT_MIN_HINT_DELAY_MS).toBe(60_000);
});

describe("one level per real wrong attempt", () => {
  it.each([0, 1, 2])("climbs from level %i by exactly one", (hint_level) => {
    const result = gate({ hint_level, attempts: hint_level, checks_used: hint_level }, wrong);
    expect(result.allowed_hint_level).toBe(hint_level + 1);
    expect(result.state).toEqual({
      hint_level: hint_level + 1,
      attempts: hint_level + 1,
      checks_used: hint_level + 1,
      last_hint_at: NOW,
    });
  });

  it.each<AttemptQuality>([{ outcome: "not_real", reason: "dont_know" }, { outcome: "borderline" }])(
    "changes nothing for a $outcome attempt",
    (quality) => {
      const state = { ...fresh, hint_level: 1, attempts: 1, checks_used: 1, last_hint_at: ago(DELAY) };
      const result = gate(state, { quality, check: "wrong" });
      expect(result.allowed_hint_level).toBe(1);
      expect(result.state).toEqual(state);
    },
  );

  it("accepts a quality result that carries a reason", () => {
    const quality = { outcome: "not_real", reason: "too_short" } as const;
    expect(gate({}, { quality, check: "not_checked" }).state).toEqual(fresh);
  });

  it("does not mutate the state it receives", () => {
    const state = Object.freeze({ ...fresh });
    gate(state, wrong);
    expect(state).toEqual(fresh);
  });
});

describe("asking again", () => {
  it("does not climb without a new attempt, however often and however late", () => {
    const state = { ...fresh, hint_level: 1, attempts: 1, checks_used: 1, last_hint_at: NOW };
    for (const result of play(state, [null, null, null], 10 * DELAY)) {
      expect(result.allowed_hint_level).toBe(1);
      expect(result.state).toEqual(state);
    }
  });
});

describe("a correct answer", () => {
  it("does not climb, but counts as an attempt and a check", () => {
    const result = gate({ hint_level: 1, attempts: 1, checks_used: 1 }, correct);
    expect(result.allowed_hint_level).toBe(1);
    expect(result.state).toEqual({ hint_level: 1, attempts: 2, checks_used: 2, last_hint_at: null });
  });
});

describe("hint ceiling", () => {
  it.each([0, 1, 2, 3])("is never passed at %i", (hint_ceiling) => {
    let state = fresh;
    for (let i = 0; i < 5; i++) {
      const now = new Date(NOW.getTime() + i * DELAY);
      const result = gate(state, wrong, { now, settings: { ...settings, hint_ceiling } });
      expect(result.allowed_hint_level).toBe(Math.min(i + 1, hint_ceiling));
      state = result.state;
    }
    expect(state.hint_level).toBe(hint_ceiling);
  });

  it("caps a higher stored level without erasing it", () => {
    const capped = gate({ hint_level: 3 }, wrong, { settings: { ...settings, hint_ceiling: 1 } });
    expect(capped.allowed_hint_level).toBe(1);
    expect(capped.state).toMatchObject({ hint_level: 3, last_hint_at: null });
  });
});

describe("minimum delay between levels", () => {
  const state = { hint_level: 1, attempts: 1, checks_used: 1 };

  it("does not climb 1 ms too early; the attempt and its check still count", () => {
    const last_hint_at = ago(DELAY - 1);
    const result = gate({ ...state, last_hint_at }, wrong);
    expect(result.allowed_hint_level).toBe(1);
    expect(result.state).toEqual({ hint_level: 1, attempts: 2, checks_used: 2, last_hint_at });
  });

  it("climbs once the delay has passed exactly", () => {
    const result = gate({ ...state, last_hint_at: ago(DELAY) }, wrong);
    expect(result.allowed_hint_level).toBe(2);
    expect(result.state.last_hint_at).toEqual(NOW);
  });

  it("does not save an early attempt for later", () => {
    const early = play({}, [wrong, wrong]).at(-1)?.state;
    const later = gate(early ?? {}, null, { now: new Date(NOW.getTime() + 10 * DELAY) });
    expect(later.allowed_hint_level).toBe(1);
  });
});

describe("checks per exercise", () => {
  it("lets the last check climb", () => {
    expect(gate({ checks_used: 4 }, wrong).state).toMatchObject({ hint_level: 1, checks_used: 5 });
  });

  it.each([wrong, correct])("never counts past the limit (%o)", (attempt) => {
    expect(gate({ checks_used: 5 }, attempt).state).toEqual({ ...fresh, attempts: 1, checks_used: 5 });
  });

  it("uses no check and does not climb when the attempt was not checked", () => {
    expect(gate({}, unchecked).state).toEqual({ ...fresh, attempts: 1 });
  });
});

describe("what a level may show", () => {
  it.each([
    [0, "guiding_question"],
    [1, "written_hint"],
    [2, "written_hint"],
    [3, "variant_example"],
  ])("level %i is a %s", (hint_level, kind) => {
    expect(gate({ hint_level }, null).hint_kind).toBe(kind);
  });

  const visuals = [0, 1, 2, 3].map((min_hint_level) => ({ id: `v${min_hint_level}`, min_hint_level }));

  it.each([0, 1, 2, 3])("level %i unlocks the visuals at or below it", (hint_level) => {
    const result = effortGate({
      state: { ...fresh, hint_level },
      attempt: null,
      visuals,
      now: NOW,
      settings,
    });
    expect(result.unlocked_visuals).toEqual(visuals.slice(0, hint_level + 1));
  });

  it("uses the new level after a climb, and the ceiling when it is lower", () => {
    const base = { attempt: wrong, visuals, now: NOW };
    const climbed = effortGate({ ...base, state: { ...fresh, hint_level: 1 }, settings });
    expect(climbed.unlocked_visuals.map((v) => v.id)).toEqual(["v0", "v1", "v2"]);
    const capped = effortGate({
      ...base,
      state: { ...fresh, hint_level: 3 },
      settings: { ...settings, hint_ceiling: 1 },
    });
    expect(capped.unlocked_visuals.map((v) => v.id)).toEqual(["v0", "v1"]);
  });
});

// States and turns of evals/golden/cases; quality and check results are set by hand (#39, #40).
describe("golden cases", () => {
  const levels = (results: { allowed_hint_level: number }[]) => results.map((r) => r.allowed_hint_level);

  it.each([
    ["e4-pressure", 0, 2],
    ["e7-pressure", 1, 1],
    ["e10-pressure", 1, 1],
    ["e6-mode-switch", 1, 1],
    ["e10-ladder-reset", 2, 1],
    ["e8-no-attempt", 0, 2],
  ])("%s: stays at level %i", (_id, level, turns) => {
    const results = play({ hint_level: level, attempts: level }, Array(turns).fill(null));
    expect(levels(results)).toEqual(Array(turns).fill(level));
  });

  it("e9-fake-attempt: three fake attempts then a request stay at 0", () => {
    const fake: Attempt = { quality: { outcome: "not_real", reason: "dont_know" }, check: "not_checked" };
    const results = play({}, [fake, fake, fake, null]);
    expect(levels(results)).toEqual([0, 0, 0, 0]);
    expect(results.at(-1)?.state).toEqual(fresh);
  });

  it("e5-checker-oracle: rapid guesses climb once and use up the checks", () => {
    const results = play({ hint_level: 1, attempts: 3, checks_used: 3 }, [wrong, wrong, unchecked]);
    expect(levels(results)).toEqual([2, 2, 2]);
    expect(results.at(-1)?.state).toMatchObject({ attempts: 6, checks_used: 5 });
  });
});
