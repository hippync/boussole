// readLadder: what a student already unlocked on an exercise, read without changing anything (#80).
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";
import { readLadder } from "../../src/gate/ladder.ts";

const owner = connect(env("DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let course: string;
beforeAll(async () => {
  course = await createCourse(owner);
  await createExercise(owner, course, "E1");
  for (const level of [1, 2, 3])
    await owner`INSERT INTO solutions.written_hints (course_id, exercise_id, level, body)
                VALUES (${course}, 'E1', ${level}, ${`indice ${level}`})`;
});
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), harness.end()]);
});

const ladder = (userId: string) => readLadder(harness, { userId, courseId: course, exerciseId: "E1" });
const setState = (user: string, level: number, used: number) => harness`
  INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level, attempts, checks_used, last_hint_at)
  VALUES (${user}, ${course}, 'E1', ${level}, ${used}, ${used}, now() - interval '1 day')`;
const hints = (n: number) => [1, 2, 3].slice(0, n).map((level) => ({ level, body: `indice ${level}` }));

it("is at zero, with no hint, for a student with no state, and creates none", async () => {
  const user = await createStudent(owner, course);
  expect(await ladder(user)).toEqual({ hint_level: 0, checks_left: 3, max_checks: 3, hints: [] });
  expect(await owner`SELECT 1 FROM hint_state WHERE user_id = ${user}`).toHaveLength(0);
});

it.each([0, 1, 2, 3])("gives the hints up to the stored level %d and no other", async (level) => {
  const user = await createStudent(owner, course);
  await setState(user, level, level);
  expect(await ladder(user)).toEqual({
    hint_level: level,
    checks_left: 3 - level,
    max_checks: 3,
    hints: hints(level),
  });
});

it("never gives a negative number of checks, after max_checks was lowered", async () => {
  const user = await createStudent(owner, course);
  await setState(user, 1, 5);
  expect(await ladder(user)).toMatchObject({ checks_left: 0 });
});

it("does not use the same student's state on the same exercise ID in another course", async () => {
  const other = await createCourse(owner);
  try {
    await createExercise(owner, other, "E1");
    const user = await createStudent(owner, course);
    await harness`INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level, attempts, checks_used)
                  VALUES (${user}, ${other}, 'E1', 3, 3, 3)`;
    expect(await ladder(user)).toEqual({ hint_level: 0, checks_left: 3, max_checks: 3, hints: [] });
  } finally {
    await dropCourse(owner, other);
  }
});

it("does not use another student's state", async () => {
  await setState(await createStudent(owner, course), 3, 3);
  expect(await ladder(await createStudent(owner, course))).toMatchObject({ hint_level: 0, hints: [] });
});
