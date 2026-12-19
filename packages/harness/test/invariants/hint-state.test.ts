// Invariant: one hint state per student × exercise, written by the harness role only (ADRs 0005, 0010).
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let course: string;

beforeAll(async () => {
  course = await createCourse(owner);
  await createExercise(owner, course, "E1");
});
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), appSql.end(), harness.end()]);
});

/** A new student with an untouched hint state on E1. */
async function studentOnE1(): Promise<string> {
  const user = await createStudent(owner, course);
  await harness`INSERT INTO hint_state (user_id, course_id, exercise_id) VALUES (${user}, ${course}, 'E1')`;
  return user;
}
const statesOf = (user: string) => owner`SELECT * FROM hint_state WHERE user_id = ${user}`;

describe("hint_state rows", () => {
  it("start at zero, with no hint given", async () => {
    expect(await statesOf(await studentOnE1())).toMatchObject([
      { hint_level: 0, attempts: 0, checks_used: 0, last_hint_at: null, leak_score: 0 },
    ]);
  });

  it.each([
    ["hint_level", 4],
    ["hint_level", -1],
    ["attempts", -1],
    ["checks_used", -1],
    ["leak_score", -0.1],
  ])("refuse %s = %d", async (column, value) => {
    const user = await studentOnE1();
    await expect(
      harness`UPDATE hint_state SET ${harness({ [column]: value })} WHERE user_id = ${user}`,
    ).rejects.toThrow(/check constraint/);
  });

  it("go when the student goes", async () => {
    const user = await studentOnE1();
    await owner`DELETE FROM users WHERE id = ${user}`;
    expect(await statesOf(user)).toEqual([]);
  });

  it("go when the exercise goes", async () => {
    await createExercise(owner, course, "E2");
    const user = await createStudent(owner, course);
    await harness`INSERT INTO hint_state (user_id, course_id, exercise_id) VALUES (${user}, ${course}, 'E2')`;
    await owner`DELETE FROM exercises WHERE course_id = ${course} AND id = 'E2'`;
    expect(await statesOf(user)).toEqual([]);
  });
});

describe("hint_state grants", () => {
  it("let the app role read, never write", async () => {
    const user = await studentOnE1();
    expect(await appSql`SELECT 1 FROM hint_state WHERE user_id = ${user}`).toHaveLength(1);
    for (const write of [
      "INSERT INTO hint_state (user_id, course_id, exercise_id) SELECT user_id, course_id, 'E1' FROM hint_state",
      "UPDATE hint_state SET hint_level = 3 WHERE false",
      "DELETE FROM hint_state WHERE false",
    ]) {
      await expect(appSql.unsafe(write)).rejects.toThrow(/permission denied/);
    }
  });

  it("let the harness role update a state, never delete it", async () => {
    const user = await studentOnE1();
    await harness`UPDATE hint_state SET hint_level = 1 WHERE user_id = ${user}`;
    expect(await statesOf(user)).toMatchObject([{ hint_level: 1 }]);
    await expect(harness`DELETE FROM hint_state WHERE user_id = ${user}`).rejects.toThrow(
      /permission denied/,
    );
  });
});
