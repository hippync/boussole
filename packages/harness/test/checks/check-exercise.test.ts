// The answer checker against the database (#40, #47): harness role, check limit, no key read for nothing, and
// the judge for rubrics and borderline attempts (fake judge, no AWS call). Keys and rubrics are made up.
// E2 has no answer key: reading it would throw, so a result on E2 proves the key was not read.
import { connect, env } from "@boussole/db";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, createStudent, dropCourse } from "../../../../test/fixtures.ts";
import { answerVsExpectedFor, checkExerciseAttempt } from "../../src/checks/check-exercise.ts";
import { gateTurn } from "../../src/gate/store.ts";
import { DEFAULT_HINT_CEILING } from "../../src/gate/effort-gate.ts";
import { fakeProvider } from "../../src/loop/provider.ts";

const owner = connect(env("DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
const real = { outcome: "real" } as const;
const borderline = { outcome: "borderline" } as const;
const statement = "Énoncé de test.";
const NO_CALL = { llmCalls: 0, tokens: 0 };

let course: string;
let user: string;
const on = (exerciseId: string) => ({ courseId: course, exerciseId, userId: user });

beforeAll(async () => {
  course = await createCourse(owner);
  user = await createStudent(owner, course);
  for (const id of ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8"]) await createExercise(owner, course, id);
  const keys = {
    E1: { check_type: "exact", expected: "oui" },
    E3: { check_type: "rubric", rubric: ["Nomme le risque"] },
    E4: {
      check_type: "per_item",
      items: { a: { type: "exact", expected: "oui" }, b: { type: "numeric", expected: 4, tolerance: 0 } },
    },
    E5: { check_type: "rubric", rubric: ["Nomme le risque", "Propose une parade"] },
    E6: {
      check_type: "per_item",
      items: { a: { type: "exact", expected: "oui" }, b: { type: "rubric", rubric: ["Explique pourquoi"] } },
    },
    E7: { check_type: "rubric", rubric: ["Nomme le risque"], pass: "both" },
    E8: { check_type: "ordered_list", expected: ["C", "A", "B"] },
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

/**
 * A fake judge that answers each verdict in order; `calls()` counts every call it got, even one past the
 * scripted verdicts (answered with a provider error).
 */
function judgeSaying(...verdicts: object[]) {
  let calls = 0;
  const answer = () => {
    const verdict = verdicts[calls++];
    return verdict
      ? fauxAssistantMessage(JSON.stringify(verdict))
      : fauxAssistantMessage("", { stopReason: "error", errorMessage: "unexpected judge call" });
  };
  const provider = fakeProvider(Array.from({ length: verdicts.length + 3 }, () => answer));
  return { judging: { judge: { provider }, statement }, calls: () => calls };
}
/** For a check the judge must not take part in. */
const noJudge = () => judgeSaying();

describe("checkExerciseAttempt", () => {
  it.each([real, borderline])(
    "an unreadable order is not checked, without the judge: %j",
    async (quality) => {
      const j = noJudge();
      expect(await checkExerciseAttempt(harness, on("E8"), "C après A", quality, j.judging)).toEqual({
        check: "not_checked",
        reason: "unreadable",
        quality,
        judge: NO_CALL,
      });
      expect(j.calls()).toBe(0);
    },
  );

  it("grades a real attempt with the exercise's key, without the judge", async () => {
    const j = noJudge();
    expect(await checkExerciseAttempt(harness, on("E1"), "Oui.", real, j.judging)).toEqual({
      check: "correct",
      quality: real,
      judge: NO_CALL,
    });
    expect(await checkExerciseAttempt(harness, on("E1"), "Non.", real, j.judging)).toMatchObject({
      check: "wrong",
    });
    expect(j.calls()).toBe(0);
  });

  it("says right or wrong per item, without the key", async () => {
    expect(await checkExerciseAttempt(harness, on("E4"), "a) oui b) 5", real, noJudge().judging)).toEqual({
      check: "wrong",
      items: [
        { id: "a", outcome: "correct" },
        { id: "b", outcome: "wrong" },
      ],
      quality: real,
      judge: NO_CALL,
    });
  });

  it("does not check an attempt that is not real, nor read the key, nor call the judge", async () => {
    const j = noJudge();
    const quality = { outcome: "not_real", reason: "dont_know" } as const;
    expect(await checkExerciseAttempt(harness, on("E2"), "je sais pas", quality, j.judging)).toEqual({
      check: "not_checked",
      reason: "not_real",
      quality,
      judge: NO_CALL,
    });
    expect(j.calls()).toBe(0);
  });

  it("refuses a check past max_checks, without reading the key or calling the judge", async () => {
    await setChecksUsed("E2", 3);
    await setChecksUsed("E3", 3);
    const j = noJudge();
    expect(await checkExerciseAttempt(harness, on("E2"), "Oui.", real, j.judging)).toMatchObject({
      check: "not_checked",
      reason: "no_checks_left",
    });
    expect(await checkExerciseAttempt(harness, on("E3"), "Le risque.", borderline, j.judging)).toEqual({
      check: "not_checked",
      reason: "no_checks_left",
      quality: borderline,
      judge: NO_CALL,
    });
    expect(j.calls()).toBe(0);
    await setChecksUsed("E3", 0);
  });

  it("still checks the last allowed attempt", async () => {
    await setChecksUsed("E1", 2);
    expect(await checkExerciseAttempt(harness, on("E1"), "Oui.", real, noJudge().judging)).toMatchObject({
      check: "correct",
    });
  });

  it("does not count checks itself: the effort gate does", async () => {
    await checkExerciseAttempt(harness, on("E1"), "Non.", real, noJudge().judging);
    const [state] =
      await harness`SELECT checks_used FROM hint_state WHERE user_id = ${user} AND exercise_id = 'E1'`;
    expect(state?.checks_used).toBe(2);
  });

  it("refuses an exercise of another course", async () => {
    const other = { courseId: "agents-ia-pilote-absent", exerciseId: "E1", userId: user };
    await expect(checkExerciseAttempt(harness, other, "Oui.", real, noJudge().judging)).rejects.toThrow(
      /exercise/i,
    );
  });
});

describe("a rubric exercise goes to the judge, once", () => {
  it.each([
    ["every criterion is met", [true, true], "correct"],
    ["one criterion is missing", [true, false], "wrong"],
    ["no criterion is met", [false, false], "wrong"],
  ])("correct only if every criterion is met: %s", async (_, criteres, check) => {
    const j = judgeSaying({ tentative: true, criteres });
    expect(
      await checkExerciseAttempt(harness, on("E5"), "Le risque est grand.", real, j.judging),
    ).toMatchObject({
      check,
      quality: real,
      judge: { llmCalls: 1 },
    });
    expect(j.calls()).toBe(1);
  });

  it("the same with pass: both", async () => {
    const j = judgeSaying({ tentative: true, criteres: [false] });
    expect(await checkExerciseAttempt(harness, on("E7"), "Le risque.", real, j.judging)).toMatchObject({
      check: "wrong",
    });
  });

  it("per_item: a wrong code item is wrong without the judge", async () => {
    const j = noJudge();
    expect(
      await checkExerciseAttempt(harness, on("E6"), "a) non b) parce que", real, j.judging),
    ).toMatchObject({
      check: "wrong",
      judge: NO_CALL,
    });
    expect(j.calls()).toBe(0);
  });

  it("per_item: once every code item is right, the judge grades the rubric item", async () => {
    const j = judgeSaying({ tentative: true, criteres: [true] });
    expect(await checkExerciseAttempt(harness, on("E6"), "a) oui b) parce que", real, j.judging)).toEqual({
      check: "correct",
      items: [
        { id: "a", outcome: "correct" },
        { id: "b", outcome: "correct" },
      ],
      quality: real,
      judge: expect.objectContaining({ llmCalls: 1 }),
    });
  });

  it("a failing judge on a per_item exercise gives no item outcome either: no free verdict", async () => {
    const provider = fakeProvider([fauxAssistantMessage("pas du JSON")]);
    const result = await checkExerciseAttempt(harness, on("E6"), "a) oui b) parce que", real, {
      judge: { provider },
      statement,
    });
    expect(result).toMatchObject({ check: "not_checked", reason: "judge_failed" });
    expect(result).not.toHaveProperty("items");
  });

  it("per_item: a rubric item missing from the attempt is wrong by code, without the judge", async () => {
    const j = noJudge();
    expect(await checkExerciseAttempt(harness, on("E6"), "a) oui", real, j.judging)).toEqual({
      check: "wrong",
      items: [
        { id: "a", outcome: "correct" },
        { id: "b", outcome: "wrong" },
      ],
      quality: real,
      judge: NO_CALL,
    });
    expect(j.calls()).toBe(0);
  });

  it('an attempt code found real stays real: the judge\'s "tentative": false does not override it', async () => {
    const j = judgeSaying({ tentative: false, criteres: [true, true] });
    expect(
      await checkExerciseAttempt(harness, on("E5"), "Le risque est grand.", real, j.judging),
    ).toMatchObject({
      check: "correct",
      quality: real,
      judge: { llmCalls: 1 },
    });
  });

  it.each([
    ["not JSON", "Le corrigé : Nomme le risque"],
    ["a wrong number of criteria", JSON.stringify({ tentative: true, criteres: [true] })],
  ])("a failing judge (%s) gives no verdict and counts no check", async (_, text) => {
    const provider = fakeProvider([fauxAssistantMessage(text)]);
    const result = await checkExerciseAttempt(harness, on("E5"), "Le risque.", real, {
      judge: { provider },
      statement,
    });
    expect(result).toMatchObject({ check: "not_checked", reason: "judge_failed", judge: { llmCalls: 1 } });
    expect(JSON.stringify(result)).not.toContain("Nomme le risque");
  });

  it("a judged attempt counts one check in the effort gate, like a code check", async () => {
    const settings = { hint_ceiling: DEFAULT_HINT_CEILING, min_hint_delay_ms: 0, max_checks: 3 };
    const result = await checkExerciseAttempt(
      harness,
      on("E3"),
      "Le risque est grand.",
      real,
      judgeSaying({ tentative: true, criteres: [false] }).judging,
    );
    expect(result.check).toBe("wrong");
    const gate = await gateTurn(harness, on("E3"), {
      attempt: { quality: result.quality, check: result.check },
      visuals: [],
      now: new Date(),
      settings,
    });
    expect(gate.state).toMatchObject({ checks_used: 1, hint_level: 1, attempts: 1 });
  });
});

describe("a borderline attempt goes to the judge", () => {
  it("judged real: checked by code, in the same turn", async () => {
    await setChecksUsed("E1", 0);
    const j = judgeSaying({ tentative: true });
    expect(await checkExerciseAttempt(harness, on("E1"), "oui", borderline, j.judging)).toEqual({
      check: "correct",
      quality: real,
      judge: expect.objectContaining({ llmCalls: 1 }),
    });
  });

  it("judged not real: not checked, and the gate does not count it", async () => {
    const j = judgeSaying({ tentative: false });
    const result = await checkExerciseAttempt(harness, on("E1"), "bof", borderline, j.judging);
    expect(result).toMatchObject({
      check: "not_checked",
      reason: "not_real",
      quality: { outcome: "not_real", reason: "judge" },
    });
  });

  it("a failing judge: stays borderline, not checked", async () => {
    const provider = fakeProvider([fauxAssistantMessage("pas du JSON")]);
    expect(
      await checkExerciseAttempt(harness, on("E1"), "oui", borderline, { judge: { provider }, statement }),
    ).toMatchObject({ check: "not_checked", reason: "judge_failed", quality: borderline });
  });

  it("on a rubric exercise, one call decides both the attempt and the criteria", async () => {
    const j = judgeSaying({ tentative: false, criteres: [true] });
    expect(await checkExerciseAttempt(harness, on("E3"), "le risque", borderline, j.judging)).toMatchObject({
      check: "not_checked",
      reason: "not_real",
      judge: { llmCalls: 1 },
    });
    expect(j.calls()).toBe(1);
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
