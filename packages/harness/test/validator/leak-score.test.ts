// The leak score is cumulative per student × exercise, in hint_state (docs/SECURITY.md rule 3).
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";
import { addLeakScore, leakScoresOf } from "../../src/validator/leak-score.ts";

const owner = connect(env("DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let course: string;

beforeAll(async () => {
  course = await createCourse(owner);
  await createExercise(owner, course, "E1");
  await createExercise(owner, course, "E2");
});
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), harness.end()]);
});

describe("leak score", () => {
  it("is 0 before any reply", async () => {
    const user = await createStudent(owner, course);
    expect(await leakScoresOf(harness, user, course)).toEqual(new Map());
  });

  it("adds up across replies, per student × exercise", async () => {
    const user = await createStudent(owner, course);
    expect(await addLeakScore(harness, user, course, "E1", 0.25)).toBe(0.25);
    expect(await addLeakScore(harness, user, course, "E1", 0.25)).toBe(0.5);
    expect(await leakScoresOf(harness, user, course)).toEqual(new Map([["E1", 0.5]]));
    const other = await createStudent(owner, course);
    expect(await leakScoresOf(harness, other, course)).toEqual(new Map());
  });

  it("reads the scores of one course only", async () => {
    const user = await createStudent(owner, course);
    const second = await createCourse(owner);
    await createExercise(owner, second, "E1");
    await addLeakScore(harness, user, second, "E1", 0.5);
    const here = await leakScoresOf(harness, user, course);
    const there = await leakScoresOf(harness, user, second);
    await dropCourse(owner, second);
    expect(here).toEqual(new Map());
    expect(there).toEqual(new Map([["E1", 0.5]]));
  });

  it("leaves the effort gate's columns as they are", async () => {
    const user = await createStudent(owner, course);
    const last = new Date("2026-12-01T10:00:00Z");
    await harness`INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level, attempts, checks_used, last_hint_at)
                  VALUES (${user}, ${course}, 'E1', 2, 3, 1, ${last})`;
    await addLeakScore(harness, user, course, "E1", 0.25);
    const [state] = await harness`SELECT * FROM hint_state WHERE user_id = ${user}`;
    expect(state).toMatchObject({
      hint_level: 2,
      attempts: 3,
      checks_used: 1,
      last_hint_at: last,
      leak_score: 0.25,
    });
  });
});
