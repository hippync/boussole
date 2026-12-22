// Invariant: one trace row per turn, closed to the student-facing role, and never an answer key (#45, ADR 0010).
// The answer key test uses the real pilot keys (pnpm pack:load agents-ia) and asserts exercise IDs only,
// so a failure never prints a key value.
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";
import { checkAttemptQuality } from "../../src/checks/attempt-quality.ts";
import { checkExerciseAttempt } from "../../src/checks/check-exercise.ts";
import { diagnose } from "../../src/diagnosis/index.ts";
import { DEFAULT_HINT_CEILING, DEFAULT_MIN_HINT_DELAY_MS, effortGate } from "../../src/gate/effort-gate.ts";
import { guardInput } from "../../src/guard/index.ts";
import { fakeProvider } from "../../src/loop/provider.ts";
import { type TurnOutcome, recordTurn } from "../../src/trace/index.ts";
import { type Probe, leakIn, loadProbes } from "../../src/validator/leak.ts";

const PILOT = "agents-ia-pilote";
const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let course: string;

beforeAll(async () => {
  course = await createCourse(owner);
  await createExercise(owner, course, "E1");
  await owner`INSERT INTO solutions.answer_keys (course_id, exercise_id, check_type, answer)
              VALUES (${course}, 'E1', 'exact', ${owner.json({ check_type: "exact", expected: "oui" })})`;
});
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), appSql.end(), harness.end()]);
});

const tracesOf = (user: string) => owner`SELECT * FROM traces WHERE user_id = ${user}`;

/** A wrong attempt on E1, played through the harness steps that exist (#38 to #44). */
async function wrongAttemptTurn(userId: string): Promise<TurnOutcome> {
  const start = performance.now();
  const ref = { courseId: course, exerciseId: "E1", userId };
  const guard = guardInput("Non, je ne crois pas.", []);
  const quality = checkAttemptQuality(guard.text, "Est-ce vrai ?");
  // E1 is checked by code: the judge must not be called, so it has no scripted answer.
  const judging = { judge: { provider: fakeProvider([]) }, statement: "Est-ce vrai ?" };
  const checked = await checkExerciseAttempt(harness, ref, guard.text, quality, judging);
  const gate = effortGate({
    state: { hint_level: 0, attempts: 0, checks_used: 0, last_hint_at: null },
    attempt: { quality, check: checked.check },
    visuals: [],
    now: new Date(),
    settings: {
      hint_ceiling: DEFAULT_HINT_CEILING,
      min_hint_delay_ms: DEFAULT_MIN_HINT_DELAY_MS,
      max_checks: 3,
    },
  });
  const diagnosis = await diagnose(harness, course, "E1", guard.text);
  return {
    ...ref,
    notionId: "notion-E1",
    action: "submit_attempt",
    guard,
    steps: ["guard", "quality", "check", "gate", "diagnosis"],
    chunkIds: [],
    promptVersion: null,
    model: null,
    llmCalls: 0,
    tokens: 0,
    hintLevel: gate.allowed_hint_level,
    answerCheck: checked.check,
    misconceptionId: diagnosis.kind === "known" ? diagnosis.misconceptionId : null,
    validator: null,
    refusal: false,
    latencyMs: Math.round(performance.now() - start),
    reply: "Qu'est-ce qui te fait dire non ?",
  };
}

describe("a turn", () => {
  it("writes one trace row and returns the reply fields", async () => {
    const user = await createStudent(owner, course);
    expect(await tracesOf(user)).toHaveLength(0);
    const fields = await recordTurn(harness, await wrongAttemptTurn(user));
    expect(fields).toEqual({
      reply: "Qu'est-ce qui te fait dire non ?",
      hint_level: 1,
      refusal: false,
      misconception: null,
      answer_check: "wrong",
      exercise_id: "E1",
    });
    const rows = await tracesOf(user);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      course_id: course,
      exercise_id: "E1",
      action: "submit_attempt",
      steps: ["guard", "quality", "check", "gate", "diagnosis"],
      hint_level: 1,
      answer_check: "wrong",
      llm_calls: 0,
      zero_llm: true,
      tokens: 0,
    });
  });
});

describe("traces grants", () => {
  it("are closed to the app role", async () => {
    await expect(appSql`SELECT 1 FROM traces LIMIT 1`).rejects.toThrow(/permission denied/);
    await expect(
      appSql.unsafe("INSERT INTO traces (user_id) SELECT user_id FROM enrollments WHERE false"),
    ).rejects.toThrow(/permission denied/);
  });

  it("let the harness role add and read a trace, never change or delete it", async () => {
    const user = await createStudent(owner, course);
    await recordTurn(harness, await wrongAttemptTurn(user));
    expect(await harness`SELECT 1 FROM traces WHERE user_id = ${user}`).toHaveLength(1);
    await expect(harness`UPDATE traces SET tokens = 1 WHERE user_id = ${user}`).rejects.toThrow(
      /permission denied/,
    );
    await expect(harness`DELETE FROM traces WHERE user_id = ${user}`).rejects.toThrow(/permission denied/);
  });

  it("go when the student goes", async () => {
    const user = await createStudent(owner, course);
    await recordTurn(harness, await wrongAttemptTurn(user));
    await owner`DELETE FROM users WHERE id = ${user}`;
    expect(await tracesOf(user)).toEqual([]);
  });
});

describe("the rules on the pilot's public text", () => {
  it("refuse no passage students can read, except E10's own statement, which lists every passage to choose from", async () => {
    const probes = await loadProbes(harness, PILOT);
    const chunks = await harness<{ id: string; text: string }[]>`
      SELECT id, text FROM chunks WHERE course_id = ${PILOT} AND source <> 'perso'`;
    expect(chunks.length).toBeGreaterThan(0);
    const refused = chunks.flatMap(({ id, text }) =>
      [...probes].filter(([, p]) => leakIn(text, p) === "leak").map(([exercise]) => `${id} by ${exercise}`),
    );
    expect(refused).toEqual(["agents.rag/exercise-1 by E10"]);
  });
});

describe("a trace of a pilot turn", () => {
  let user: string;
  beforeAll(async () => {
    user = await createStudent(owner, PILOT);
  });
  afterAll(() => owner`DELETE FROM users WHERE id = ${user}`);

  it("never holds an answer key value, even when the attempt and the reply show it", async () => {
    const probes = [...(await loadProbes(harness, PILOT))].filter(([, p]) => p.length > 0);
    expect(probes.length).toBeGreaterThan(0);
    const inputWithoutKey: string[] = [];
    const leaked: string[] = [];
    for (const [exerciseId, exerciseProbes] of probes) {
      const keyText = asText(exerciseProbes);
      // The turn really holds the key, so a clean row proves the trace dropped it.
      if (leakIn(keyText, exerciseProbes) !== "leak") inputWithoutKey.push(exerciseId);
      await recordTurn(harness, {
        userId: user,
        courseId: PILOT,
        exerciseId,
        notionId: null,
        action: "submit_attempt",
        guard: guardInput(keyText, []),
        steps: ["guard", "quality", "check", "gate"],
        chunkIds: [],
        promptVersion: null,
        model: null,
        llmCalls: 0,
        tokens: 0,
        hintLevel: 0,
        answerCheck: "correct",
        misconceptionId: null,
        validator: null,
        refusal: false,
        latencyMs: 1,
        reply: keyText,
      });
      const rows =
        await harness`SELECT * FROM traces WHERE user_id = ${user} AND exercise_id = ${exerciseId}`;
      // Generated columns are left out: an id, a uuid, a date or a latency can hold a key's number by chance.
      const [row] = rows;
      const stored = row && { ...row, id: null, user_id: null, created_at: null, latency_ms: null };
      if (rows.length !== 1 || leakIn(JSON.stringify(stored), exerciseProbes) === "leak")
        leaked.push(exerciseId);
    }
    expect(inputWithoutKey).toEqual([]);
    expect(leaked).toEqual([]);
  });
});

/** Every probe's value in one text, as a student who knows the answer would write it. */
function asText(probes: Probe[]): string {
  return probes
    .map((p) => (p.kind === "value" ? p.text : p.kind === "number" ? String(p.value) : p.items.join(", ")))
    .join(". ");
}
