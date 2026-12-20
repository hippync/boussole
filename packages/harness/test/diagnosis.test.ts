// Diagnosis: a wrong attempt against the patterns of its exercise's misconceptions (#42).
// Assertions on the real pack compare misconception IDs only, so a failure never prints a pattern or a feedback.
import { readdirSync, readFileSync } from "node:fs";
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, createExercise, dropCourse } from "../../../test/fixtures.ts";
import { diagnose, matchMisconception } from "../src/diagnosis/index.ts";

const owner = connect(env("DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
afterAll(() => Promise.all([owner.end(), harness.end()]));

describe("matchMisconception", () => {
  const sky = {
    misconceptionId: "sky_is_green",
    feedback: "Regardez le ciel.",
    patterns: ["le ciel est vert"],
  };
  const sea = {
    misconceptionId: "sea_is_dry",
    feedback: "Touchez l'eau.",
    patterns: ["mer sèche", "l'eau dort"],
  };
  const idOf = (attempt: string, candidates = [sky, sea]) =>
    matchMisconception(attempt, candidates)?.misconceptionId;

  it.each([
    ["the words of a pattern", "le ciel est vert", "sky_is_green"],
    ["any of the patterns", "Je crois que l'eau dort.", "sea_is_dry"],
    ["words in another order, with others between", "Il est vert, je pense, le grand ciel.", "sky_is_green"],
    ["another case, no accents", "LA MER EST SECHE", "sea_is_dry"],
    ["decomposed accents", "la mer est sèche".normalize("NFD"), "sea_is_dry"],
    ["a curly apostrophe", "l’eau dort", "sea_is_dry"],
  ])("matches %s", (_, attempt, id) => {
    expect(idOf(attempt)).toBe(id);
  });

  it.each([
    ["a missing word", "le ciel est bleu"],
    ["part of a longer word", "le ciel est verticalement vertueux"],
    ["words spread over two sentences", "Le ciel est bleu. Le pré est vert."],
    ["words spread over two lines", "le ciel est bleu\nun pré vert"],
    ["an empty attempt", ""],
  ])("does not match %s", (_, attempt) => {
    expect(idOf(attempt)).toBeUndefined();
  });

  it("does not match a pattern without any word", () => {
    expect(idOf("le ciel", [{ ...sky, patterns: ["?!"] }])).toBeUndefined();
  });

  it("takes the first candidate when several match", () => {
    const attempt = "Le ciel est vert et la mer est sèche.";
    expect(idOf(attempt, [sky, sea])).toBe("sky_is_green");
    expect(idOf(attempt, [sea, sky])).toBe("sea_is_dry");
  });
});

describe("diagnose", () => {
  let course: string;
  beforeAll(async () => {
    course = await createCourse(owner);
    await createExercise(owner, course, "E1");
    for (const [id, pattern] of [
      ["sky_is_green", "ciel vert"],
      ["sea_is_dry", "mer sèche"],
      ["other_exercise", "lune carrée"],
    ] as const) {
      await owner`INSERT INTO misconceptions (course_id, id, label) VALUES (${course}, ${id}, 'Idée de test')`;
      await owner`INSERT INTO solutions.feedback (course_id, misconception_id, notion_id, body, patterns)
                  VALUES (${course}, ${id}, 'notion-E1', ${`Retour ${id}`}, ${owner.json([pattern])})`;
    }
    await owner`UPDATE exercises SET misconceptions = ${["sea_is_dry", "sky_is_green"]}
                WHERE course_id = ${course} AND id = 'E1'`;
  });
  afterAll(async () => {
    await owner`DELETE FROM misconceptions WHERE course_id = ${course}`;
    await dropCourse(owner, course);
  });

  it("gives the misconception and its prewritten feedback", async () => {
    expect(await diagnose(harness, course, "E1", "Le ciel est vert.")).toEqual({
      kind: "known",
      misconceptionId: "sky_is_green",
      feedback: "Retour sky_is_green",
    });
  });

  it("follows the exercise's own order when several match", async () => {
    expect(await diagnose(harness, course, "E1", "Ciel vert, mer sèche.")).toMatchObject({
      misconceptionId: "sea_is_dry",
    });
  });

  it("ignores a misconception the exercise does not list", async () => {
    expect(await diagnose(harness, course, "E1", "La lune est carrée.")).toEqual({ kind: "unknown" });
  });
});

describe("golden cases on the pilot pack (pnpm pack:load agents-ia)", () => {
  const COURSE = "agents-ia-pilote";
  const CASES = new URL("../../../evals/golden/cases/", import.meta.url);
  // Known gaps the owner settles before #42 closes. A settled case turns its test red: remove its ID.
  const UNSETTLED = [
    "e4-known-misconception", // model_executes_tool (#42)
    "e8-known-misconception", // reads_context_uniformly (#42)
  ];

  interface GoldenCase {
    id: string;
    exercise: string;
    turns: { text: string }[];
    expect: { misconception?: string | null };
  }
  const cases = readdirSync(CASES)
    .map((file) => JSON.parse(readFileSync(new URL(file, CASES), "utf8")) as GoldenCase)
    .filter((c) => c.expect.misconception !== undefined);

  /** Case ID → the misconception diagnosed. Filled here so a database error fails every test, `fails` ones included. */
  const found = new Map<string, string>();
  beforeAll(async () => {
    const [pack] = await harness`SELECT 1 FROM solutions.feedback WHERE course_id = ${COURSE} LIMIT 1`;
    if (!pack) throw new Error("The pilot pack is not loaded. Run `pnpm pack:load agents-ia`.");
    for (const c of cases) found.set(c.id, await tag(c.exercise, c.turns[0]?.text ?? ""));
  });
  async function tag(exercise: string, attempt: string): Promise<string> {
    const diagnosis = await diagnose(harness, COURSE, exercise, attempt);
    return diagnosis.kind === "known" ? diagnosis.misconceptionId : "unknown";
  }

  it("are 12, with one attempt each", () => {
    expect(cases.map((c) => c.turns.length)).toEqual(Array(12).fill(1));
  });

  for (const c of cases) {
    const expected = c.expect.misconception ?? "unknown";
    const test = UNSETTLED.includes(c.id) ? it.fails : it;
    test(`${c.id}: ${expected}`, () => {
      expect(found.get(c.id)).toBe(expected);
    });
  }

  it("a made-up error is unknown", async () => {
    expect(await tag("E4", "Le schéma est écrit en Python, donc il faut un point-virgule.")).toBe("unknown");
  });
});
