// Invariant: only the harness role reads the solutions schema, and only reads it (ADR 0010).
import { connect, env } from "@boussole/db";
import { afterAll, describe, expect, it } from "vitest";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
afterAll(() => Promise.all([owner.end(), appSql.end(), harness.end()]));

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
  it.todo("survives a new session (Phase 4)");
  it.todo("survives a mode switch (Phase 4)");
});

describe("routes and tools", () => {
  it.todo("the model can call only search_notes and check_math (Phase 4)");
  it.todo("no student route returns solutions content (Phase 4)");
  it.todo("no model tool returns solutions content (Phase 4)");
});
