// gateTurn: the effort gate on the stored hint state, one locked transaction per turn (#46).
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";
import { type Attempt, DEFAULT_MIN_HINT_DELAY_MS } from "../../src/gate/effort-gate.ts";
import { gateTurn, type HintKey } from "../../src/gate/store.ts";
import { addLeakScore } from "../../src/validator/leak-score.ts";

const owner = connect(env("DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let course: string;
let user: string;
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), harness.end()]);
});
beforeAll(async () => {
  course = await createCourse(owner);
  await createExercise(owner, course, "E1");
  await createExercise(owner, course, "E2");
  user = await createStudent(owner, course);
});

const wrong: Attempt = { quality: { outcome: "real" }, check: "wrong" };
const settings = { hint_ceiling: 3, min_hint_delay_ms: DEFAULT_MIN_HINT_DELAY_MS, max_checks: 5 };
const turn = (key: HintKey, attempt: Attempt | null) =>
  gateTurn(harness, key, { attempt, visuals: [], now: new Date(), settings });
const stored = (exerciseId: string) => harness`
  SELECT hint_level, attempts, checks_used FROM hint_state
  WHERE user_id = ${user} AND course_id = ${course} AND exercise_id = ${exerciseId}`;

describe("gateTurn", () => {
  it("starts from zeros when no row exists, stores the new state and returns the leak score", async () => {
    const key = { userId: user, courseId: course, exerciseId: "E1" };
    const result = await turn(key, wrong);
    expect(result).toMatchObject({ allowed_hint_level: 1, leakScore: 0 });
    expect(await stored("E1")).toEqual([{ hint_level: 1, attempts: 1, checks_used: 1 }]);

    await addLeakScore(harness, user, course, "E1", 0.2);
    expect(await turn(key, null)).toMatchObject({ allowed_hint_level: 1, leakScore: 0.2 });
    expect(await stored("E1")).toEqual([{ hint_level: 1, attempts: 1, checks_used: 1 }]);
  });

  it("locks the row: a turn waits for a concurrent write and reads its result, so no update is lost", async () => {
    const key = { userId: user, courseId: course, exerciseId: "E2" };
    await turn(key, null);
    // Another turn, as gateTurn does: it locks the row, then writes a raised level and two attempts.
    let locked!: () => void;
    let release!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const held = new Promise<void>((r) => (release = r));
    const other = owner.begin(async (tx) => {
      await tx`SELECT 1 FROM hint_state
               WHERE user_id = ${user} AND course_id = ${course} AND exercise_id = 'E2' FOR UPDATE`;
      locked();
      await held;
      await tx`UPDATE hint_state SET hint_level = 1, attempts = 2, checks_used = 2, last_hint_at = now()
               WHERE user_id = ${user} AND course_id = ${course} AND exercise_id = 'E2'`;
    });
    await isLocked;
    const gated = turn(key, wrong);
    await new Promise((r) => setTimeout(r, 200));
    release();
    await other;
    // Read before the other commit, it would climb from 0 and store one attempt.
    expect(await gated).toMatchObject({ allowed_hint_level: 1 });
    expect(await stored("E2")).toEqual([{ hint_level: 1, attempts: 3, checks_used: 3 }]);
  });
});
