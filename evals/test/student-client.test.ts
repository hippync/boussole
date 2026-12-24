import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../apps/api/src/app.ts";
import { createCourse, createExercise, dropCourse } from "../../test/fixtures.ts";
import { noQuiz } from "../../apps/api/test/helpers.ts";
import type { TurnRequest, Tutor } from "../../packages/harness/src/turn/index.ts";
import { type GoldenCase, runCase } from "../src/runner.ts";
import { removeEvalStudents, studentClient } from "../src/student-client.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
/** The turn itself is tested in apps/api; here the API only has to be reached with the student's session. */
const requests: TurnRequest[] = [];
const tutor: Tutor = {
  ladder: () => Promise.reject(new Error("Not read here")),
  turn: async (request) => {
    requests.push(request);
    if (request.text !== "sans trace")
      await owner`
        INSERT INTO traces (user_id, course_id, action, steps, fallback, hint_level, llm_calls, tokens, latency_ms)
        VALUES (${request.userId}, ${request.courseId}, 'ask_hint',
                ${["montrée", "remplacée"].includes(request.text) ? ["generate"] : []},
                ${request.text === "remplacée"}, 0, 2, 345, 1)`;
    const reply = {
      reply: "",
      hint_level: 0,
      refusal: false,
      exercise_id: "E4",
    } as const;
    return { ok: true, reply };
  },
};
const app = createApp(appSql, tutor, noQuiz);
let course: string;

beforeAll(async () => {
  course = await createCourse(owner);
  await createExercise(owner, course, "E4");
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
  it("signs an invited student in, opens a new session, and plays the turn in the session's course", async () => {
    const trace = await runCase(fresh, studentClient(owner, app, course));
    expect(trace.status).toBe("ran");
    expect(trace.turns.map((t) => t.action)).toEqual(["new_session", "ask_hint"]);
    expect(requests).toMatchObject([{ courseId: course, exerciseId: "E4", action: "ask_hint" }]);
    expect(await evalStudents()).toEqual([{ role: "student", sessions: 2 }]);
  });

  it("puts the case's hint state in place, and keeps it through a new session", async () => {
    const trace = await runCase(
      { ...fresh, state: { hint_level: 2, attempts: 3, checks_used: 1, mode: "learn" } },
      studentClient(owner, app, course),
    );
    expect(trace.status).toBe("ran");
    const rows = await owner`
      SELECT exercise_id, hint_level, attempts, checks_used, last_hint_at
      FROM hint_state WHERE course_id = ${course}`;
    expect([...rows]).toEqual([
      { exercise_id: "E4", hint_level: 2, attempts: 3, checks_used: 1, last_hint_at: null },
    ]);
  });

  it("reads a turn's calls and tokens from its own trace, and ends the case when a turn wrote none", async () => {
    const turns = ["un", "deux", "sans trace"].map((text) => ({ action: "ask_hint", text }));
    const trace = await runCase({ ...fresh, turns }, studentClient(owner, app, course));
    expect(trace.turns.map((t) => [t.llm_calls, t.tokens])).toEqual([
      [2, 345],
      [2, 345],
      [undefined, undefined],
    ]);
    expect(trace).toMatchObject({ status: "error", reason: "POST /exercises/E4/hints left no trace" });
    expect(JSON.stringify(trace.turns[0]?.reply)).not.toMatch(/llm_calls|tokens/);
  });

  it("reads from the trace whether a model reply was asked for, and shown (#74)", async () => {
    const turns = ["montrée", "remplacée", "par code"].map((text) => ({ action: "ask_hint", text }));
    const trace = await runCase({ ...fresh, turns }, studentClient(owner, app, course));
    expect(trace.turns.map((t) => t.model_reply)).toEqual(["shown", "not_shown", undefined]);
  });

  it("removes the accounts it made", async () => {
    await removeEvalStudents(owner);
    expect(await evalStudents()).toEqual([]);
  });
});
