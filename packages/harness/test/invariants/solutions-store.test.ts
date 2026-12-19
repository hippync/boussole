// Invariants: only the harness role reads the solutions schema, and only reads it (ADR 0010);
// hint state outlives sessions and modes (ADR 0005).
import { randomUUID } from "node:crypto";
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let course: string;
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), appSql.end(), harness.end()]);
});

const tables = (
  await owner<{ name: string }[]>`
  SELECT format('solutions.%I', tablename) AS name FROM pg_tables WHERE schemaname = 'solutions'`
).map((r) => r.name);

describe("solutions schema", () => {
  it("has tables to protect", () => {
    expect(tables.length).toBeGreaterThan(0);
  });

  it("is closed to the student-facing app role, for every table", async () => {
    const [row] = await owner<
      { usage: boolean }[]
    >`SELECT has_schema_privilege('boussole_app', 'solutions', 'USAGE') AS usage`;
    expect(row?.usage).toBe(false);
    for (const table of tables) {
      await expect(appSql.unsafe(`SELECT * FROM ${table} LIMIT 1`)).rejects.toThrow(/permission denied/);
    }
  });

  it("is readable by the harness role, for every table", async () => {
    for (const table of tables) {
      await expect(harness.unsafe(`SELECT * FROM ${table} LIMIT 1`)).resolves.toBeDefined();
    }
  });

  it("is read-only for the harness role", async () => {
    for (const table of tables) {
      await expect(harness.unsafe(`DELETE FROM ${table} WHERE false`)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("hint state", () => {
  let user: string;
  beforeAll(async () => {
    course = await createCourse(owner);
    await createExercise(owner, course, "E1");
    user = await createStudent(owner, course);
    await openSession();
    await harness`INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level, attempts, checks_used)
                  VALUES (${user}, ${course}, 'E1', 2, 3, 1)`;
  });

  const openSession = () => appSql`
    INSERT INTO sessions (token_hash, user_id, course_id, expires_at)
    VALUES (${randomUUID()}, ${user}, ${course}, now() + interval '1 hour')`;
  const states = () => harness`SELECT * FROM hint_state WHERE user_id = ${user}`;

  it("survives a new session", async () => {
    const before = await states();
    expect(before).toMatchObject([{ hint_level: 2, attempts: 3, checks_used: 1 }]);
    await appSql`DELETE FROM sessions WHERE user_id = ${user}`;
    await openSession();
    expect(await states()).toEqual(before);
  });

  // No route has a mode yet (#48). The key guarantees it: a mode cannot have a state of its own.
  it("survives a mode switch: one state per student × exercise, whatever the mode", async () => {
    const key = await owner<{ name: string }[]>`
      SELECT a.attname AS name
      FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
      WHERE i.indrelid = 'hint_state'::regclass AND i.indisprimary`;
    expect(key.map((k) => k.name).sort()).toEqual(["course_id", "exercise_id", "user_id"]);
    await expect(
      harness`INSERT INTO hint_state (user_id, course_id, exercise_id) VALUES (${user}, ${course}, 'E1')`,
    ).rejects.toThrow(/duplicate key/);
  });
});

describe("routes and tools", () => {
  it.todo("the model can call only search_notes and check_math (Phase 4)");
  it.todo("no student route returns solutions content (Phase 4)");
  it.todo("no model tool returns solutions content (Phase 4)");
});
