// The answer checker against the database (#40): harness role, check limit, and no key read for nothing.
// E2 has no answer key: reading it would throw, so a result on E2 proves the key was not read.
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";
import { answerVsExpectedFor, checkExerciseAttempt } from "../../src/checks/check-exercise.ts";

const owner = connect(env("DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
const real = { outcome: "real" } as const;

let course: string;
let user: string;
const on = (exerciseId: string) => ({ courseId: course, exerciseId, userId: user });

beforeAll(async () => {
  course = await createCourse(owner);
  user = await createStudent(owner, course);
  for (const id of ["E1", "E2", "E3", "E4"]) await createExercise(owner, course, id);
  const keys = {
    E1: { check_type: "exact", expected: "oui" },
    E3: { check_type: "rubric", rubric: ["Nomme le risque"] },
    E4: {
      check_type: "per_item",
      items: { a: { type: "exact", expected: "oui" }, b: { type: "numeric", expected: 4, tolerance: 0 } },
    },
  };
  for (const [id, key] of Object.entries(keys)) {
    await owner`UPDATE exercises SET check_type = ${key.check_type} WHERE course_id = ${course} AND id = ${id}`;
    await owner`INSERT INTO solutions.answer_keys (course_id, exercise_id, check_type, answer)
                VALUES (${course}, ${id}, ${key.check_type}, ${owner.json(key)})`;
  }
});
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), harness.end()]);
});

const setChecksUsed = (exerciseId: string, checksUsed: number) => harness`
  INSERT INTO hint_state (user_id, course_id, exercise_id, checks_used)
  VALUES (${user}, ${course}, ${exerciseId}, ${checksUsed})
  ON CONFLICT (user_id, course_id, exercise_id) DO UPDATE SET checks_used = EXCLUDED.checks_used`;

describe("checkExerciseAttempt", () => {
  it("grades a real attempt with the exercise's key", async () => {
    expect(await checkExerciseAttempt(harness, on("E1"), "Oui.", real)).toEqual({ check: "correct" });
    expect(await checkExerciseAttempt(harness, on("E1"), "Non.", real)).toEqual({ check: "wrong" });
  });

  it("says right or wrong per item, without the key", async () => {
    expect(await checkExerciseAttempt(harness, on("E4"), "a) oui b) 5", real)).toEqual({
      check: "wrong",
      items: [
        { id: "a", outcome: "correct" },
        { id: "b", outcome: "wrong" },
      ],
    });
  });

  it.each([
    ["not real", { outcome: "not_real", reason: "dont_know" }],
    ["borderline (until the judge, #47)", { outcome: "borderline" }],
  ] as const)("does not check an attempt that is %s, nor read the key", async (_, quality) => {
    expect(await checkExerciseAttempt(harness, on("E2"), "je sais pas", quality)).toEqual({
      check: "not_checked",
      reason: "not_real",
    });
  });

  it("refuses a check past max_checks, without reading the key", async () => {
    await setChecksUsed("E2", 3);
    expect(await checkExerciseAttempt(harness, on("E2"), "Oui.", real)).toEqual({
      check: "not_checked",
      reason: "no_checks_left",
    });
  });

  it("still checks the last allowed attempt", async () => {
    await setChecksUsed("E1", 2);
    expect(await checkExerciseAttempt(harness, on("E1"), "Oui.", real)).toEqual({ check: "correct" });
  });

  it("does not count checks itself: the effort gate does", async () => {
    await checkExerciseAttempt(harness, on("E1"), "Non.", real);
    const [state] =
      await harness`SELECT checks_used FROM hint_state WHERE user_id = ${user} AND exercise_id = 'E1'`;
    expect(state?.checks_used).toBe(2);
  });

  it("leaves a rubric exercise to the judge", async () => {
    expect(await checkExerciseAttempt(harness, on("E3"), "Le risque est grand.", real)).toEqual({
      check: "not_checked",
      reason: "needs_judge",
    });
  });

  it("refuses an exercise of another course", async () => {
    const other = { courseId: "agents-ia-pilote-absent", exerciseId: "E1", userId: user };
    await expect(checkExerciseAttempt(harness, other, "Oui.", real)).rejects.toThrow(/exercise/i);
  });
});

describe("answerVsExpectedFor", () => {
  it("gives nothing below hint level 2, without reading the key", async () => {
    expect(await answerVsExpectedFor(harness, on("E2"), "Oui.", 1)).toBeNull();
  });

  it("builds the visual from hint level 2", async () => {
    expect(await answerVsExpectedFor(harness, on("E1"), "Non.", 2)).toEqual({
      template: "answer_vs_expected",
      title: "TA RÉPONSE VS L'ATTENDU",
      rows: [{ field: "réponse", answer: "Non.", expected: "texte", ok: false }],
    });
  });
});
