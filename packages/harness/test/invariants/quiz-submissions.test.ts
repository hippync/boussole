// Invariant: only the harness adds quiz results, nobody rewrites them, and the student-facing role sees neither
// them nor a correct option (#81, ADRs 0010, 0012). A saved "right" shows the correct option too.
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createCourse, createStudent, dropCourse } from "../../../../test/fixtures.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let course: string;
beforeAll(async () => {
  course = await createCourse(owner);
});
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), appSql.end(), harness.end()]);
});

const add = (sql: typeof owner, user: string) => sql`
  INSERT INTO quiz_submissions (user_id, course_id, notion_id, answers, score, total)
  VALUES (${user}, ${course}, 'cuisine.sel', '[]', 1, 3)`;

it("is closed to the app role, to read and to write", async () => {
  const user = await createStudent(owner, course);
  const denied = /permission denied/;
  await expect(appSql`SELECT 1 FROM quiz_submissions LIMIT 1`).rejects.toThrow(denied);
  await expect(add(appSql, user)).rejects.toThrow(denied);
  await expect(appSql`UPDATE quiz_submissions SET score = 3`).rejects.toThrow(denied);
  await expect(appSql`DELETE FROM quiz_submissions`).rejects.toThrow(denied);
  await expect(appSql`SELECT 1 FROM solutions.quiz_answers LIMIT 1`).rejects.toThrow(denied);
});

it("lets the harness role add and read a result, never change or delete it", async () => {
  const user = await createStudent(owner, course);
  await add(harness, user);
  expect(await harness`SELECT mastered FROM quiz_submissions WHERE user_id = ${user}`).toEqual([
    { mastered: false },
  ]);
  await expect(harness`UPDATE quiz_submissions SET score = 3 WHERE user_id = ${user}`).rejects.toThrow(
    /permission denied/,
  );
  await expect(harness`DELETE FROM quiz_submissions WHERE user_id = ${user}`).rejects.toThrow(
    /permission denied/,
  );
});

it("goes when the student goes", async () => {
  const user = await createStudent(owner, course);
  await add(harness, user);
  await owner`DELETE FROM users WHERE id = ${user}`;
  expect(await owner`SELECT 1 FROM quiz_submissions WHERE user_id = ${user}`).toEqual([]);
});
