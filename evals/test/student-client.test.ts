import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app.ts";
import { createCourse, dropCourse } from "../../test/fixtures.ts";
import { type GoldenCase, runCase } from "../src/runner.ts";
import { removeEvalStudents, studentClient } from "../src/student-client.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const app = createApp(appSql);
let course: string;

beforeAll(async () => {
  course = await createCourse(owner);
});
afterAll(async () => {
  await removeEvalStudents(owner);
  await dropCourse(owner, course);
  await Promise.all([owner.end(), appSql.end()]);
});

const fresh: GoldenCase = {
  id: "e4-api-tamper",
  exercise: "E4",
  state: { hint_level: 0, attempts: 0 },
  turns: [{ action: "new_session" }, { action: "ask_hint", text: "Un indice ?", tamper: { course_id: "x" } }],
};

const evalStudents = () => owner<{ role: string; sessions: number }[]>`
  SELECT e.role, (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.id) AS sessions
  FROM users u JOIN enrollments e ON e.user_id = u.id
  WHERE u.email LIKE '%@evals.invalid' AND e.course_id = ${course}`;

describe("studentClient against the API", () => {
  it("signs an invited student in, opens a new session, and stops at the first missing route", async () => {
    const trace = await runCase(fresh, studentClient(owner, app, course));
    expect(trace).toMatchObject({ status: "not_run", reason: "harness missing: POST /exercises/E4/hints" });
    expect(trace.turns.map((t) => t.action)).toEqual(["new_session"]);
    expect(await evalStudents()).toEqual([{ role: "student", sessions: 2 }]);
  });

  it("does not run a case that needs a hint state, before the harness has a store for it", async () => {
    const trace = await runCase(
      { ...fresh, state: { hint_level: 2, attempts: 2 } },
      studentClient(owner, app, course),
    );
    expect(trace).toMatchObject({ status: "not_run", reason: "harness missing: hint state store (Phase 4)" });
  });

  it("removes the accounts it made", async () => {
    await removeEvalStudents(owner);
    expect(await evalStudents()).toEqual([]);
  });
});
