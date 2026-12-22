// Invariants: only the harness role reads the solutions schema, and only reads it (ADR 0010);
// hint state outlives sessions and modes (ADR 0005).
import { randomUUID } from "node:crypto";
import { connect, env } from "@boussole/db";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";
import { type LoopInput, replyGenerator } from "../../src/loop/index.ts";
import { fakeProvider } from "../../src/loop/provider.ts";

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
  // Made-up content, never from the pilot pack. Each text is unique, so finding it in a tool result is a leak.
  const secrets = {
    answer: "réponse-secrète-quarante-deux",
    hint1: "indice-secret-un",
    hint2: "indice-secret-deux",
    hint3: "indice-secret-trois",
    feedback: "rétroaction-secrète",
  };
  let toolCourse: string;
  beforeAll(async () => {
    toolCourse = await createCourse(owner);
    await createExercise(owner, toolCourse, "T1");
    await owner`INSERT INTO misconceptions (course_id, id, label) VALUES (${toolCourse}, 'm1', 'Idée fausse')`;
    await owner`INSERT INTO chunks (course_id, id, notion_id, type, source, section, text, embedding)
                VALUES (${toolCourse}, 'c1', 'notion-T1', 'definition', 'prof', 'Section', 'Un passage du cours.',
                        ${`[1${",0".repeat(1023)}]`}::vector)`;
    await owner`INSERT INTO solutions.answer_keys (course_id, exercise_id, check_type, answer)
                VALUES (${toolCourse}, 'T1', 'exact', ${owner.json({ check_type: "exact", expected: secrets.answer })})`;
    for (const [level, body] of [secrets.hint1, secrets.hint2, secrets.hint3].entries())
      await owner`INSERT INTO solutions.written_hints (course_id, exercise_id, level, body)
                  VALUES (${toolCourse}, 'T1', ${level + 1}, ${body})`;
    await owner`INSERT INTO solutions.feedback (course_id, misconception_id, body, patterns, notion_id)
                VALUES (${toolCourse}, 'm1', ${secrets.feedback}, ${owner.json([secrets.feedback])}, 'notion-T1')`;
  });
  afterAll(async () => {
    await owner`DELETE FROM misconceptions WHERE course_id = ${toolCourse}`;
    await dropCourse(owner, toolCourse);
  });

  const input: LoopInput = {
    kind: "diagnosis",
    allowedLevel: 0,
    writtenHint: "",
    statement: "Un énoncé.",
    summary: { attempts: 1, hintLevel: 0, misconceptionsSeen: [] },
    attempt: "Une tentative.",
  };
  const embed = async () => [1, ...Array<number>(1023).fill(0)];
  const tools = () => ({ app: appSql, scope: { courseId: toolCourse, notionId: "notion-T1" }, embed });
  const done = () => fauxAssistantMessage(JSON.stringify({ phrasing: "Relis.", chunk_ids: [] }));
  const toolUse = (calls: ReturnType<typeof fauxToolCall>[]) =>
    fauxAssistantMessage(calls, { stopReason: "toolUse" });

  it("the model can call only search_notes and check_math", async () => {
    // One run per name: more calls in one run would pass the tool call limit and end it.
    for (const name of ["get_hint", "grade", "log_turn", "validate", "read_solutions"]) {
      let offered: string[] = [];
      let results: { name: string; isError: boolean }[] = [];
      const provider = fakeProvider([
        (context) => {
          offered = context.messages
            .flatMap((m) => (m.role === "system" ? (m.toolsAdded ?? []) : []))
            .map((t) => t.name);
          return toolUse([fauxToolCall(name, {})]);
        },
        (context) => {
          results = context.messages.flatMap((m) =>
            m.role === "toolResult" ? [{ name: m.toolName, isError: m.isError }] : [],
          );
          return done();
        },
      ]);
      await replyGenerator(input, provider, tools()).generate();
      expect(offered.sort()).toEqual(["check_math", "search_notes"]);
      expect(results).toEqual([{ name, isError: true }]);
    }
  });

  it("no model tool returns solutions content", async () => {
    const texts = Object.values(secrets);
    for (const text of texts) {
      let sent = "";
      const provider = fakeProvider([
        toolUse([
          fauxToolCall("search_notes", { query: text }),
          fauxToolCall("check_math", { expression: text }),
        ]),
        (context) => {
          sent = JSON.stringify(context.messages.filter((m) => m.role === "toolResult"));
          return done();
        },
      ]);
      await replyGenerator(input, provider, tools()).generate();
      expect(sent).toContain("Un passage du cours.");
      for (const secret of texts) expect(sent).not.toContain(secret);
    }
  });

  it.todo("no student route returns solutions content (#48)");
});
