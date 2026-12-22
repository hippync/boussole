// Every pilot exercise checked by code accepts its own key, written as a student would (pnpm pack:load agents-ia).
// Assertions compare outcomes only, so a failure never prints a key value.
import type { AnswerKey, ItemCheck } from "@boussole/course-pack";
import { connect, env } from "@boussole/db";
import { afterAll, describe, expect, it } from "vitest";
import { checkAnswer } from "../../src/checks/answer-check.ts";
import { answerKeyFor } from "../../src/solutions/answer-key.ts";
import { visibleTexts } from "../../src/turn/match.ts";

const COURSE = "agents-ia-pilote";
const harness = connect(env("HARNESS_DATABASE_URL"));
const app = connect(env("APP_DATABASE_URL"));
afterAll(() => Promise.all([harness.end(), app.end()]));

const exercises = await harness<{ id: string }[]>`
  SELECT id FROM exercises WHERE course_id = ${COURSE} AND check_type <> 'rubric' ORDER BY id`;

describe("pilot answer keys", () => {
  it("has exercises checked by code", () => {
    expect(exercises.length).toBeGreaterThan(0);
  });

  it.each(exercises.map((e) => e.id))("%s accepts its own key as an attempt", async (id) => {
    const key = await answerKeyFor(harness, COURSE, id);
    const result = checkAnswer(key, asAttempt(key));
    const expected = key.check_type === "per_item" && hasRubric(key) ? "needs_judge" : "correct";
    expect(result.outcome).toBe(expected);
    for (const item of result.items ?? []) expect([item.id, item.outcome]).not.toEqual([item.id, "wrong"]);
  });

  // Only outcomes are compared: neither the order nor the text is ever printed.
  it("E5 accepts its order in a sentence and refuses it with two letters swapped", async () => {
    const key = await answerKeyFor(harness, COURSE, "E5");
    if (key.check_type !== "ordered_list") throw new Error("E5 is not an ordered list");
    const [first = "", second = "", ...rest] = key.expected;
    const forms: ((l: string[]) => string)[] = [
      (l) => l.join(" puis "),
      (l) => `${l.slice(0, -1).join(", ")} et ${l.at(-1)}`,
      (l) => l.join("-"),
      (l) => l.map((x, i) => `${i + 1}) ${x}`).join(" "),
      (l) => l.map((x) => `${x})`).join(", "),
      (l) => `D'abord ${l.join(", ensuite ")}.`,
    ];
    const grade = (l: string[]) => forms.map((write) => checkAnswer(key, write(l)).outcome);
    expect(grade(key.expected)).toEqual(forms.map(() => "correct"));
    expect(grade([second, first, ...rest])).toEqual(forms.map(() => "wrong"));
  });
});

// An unreadable order costs no check and may confirm which letters are in the key (docs/SECURITY.md, checker as oracle).
// Only booleans are compared: no letter is ever printed.
it("the statement already shows every letter of each single-letter key", async () => {
  const { statements } = await visibleTexts(app, COURSE);
  let letterKeys = 0;
  for (const { id } of exercises) {
    const key = await answerKeyFor(harness, COURSE, id);
    if (key.check_type !== "ordered_list" || !key.expected.every((e) => /^\p{L}$/u.test(e))) continue;
    letterKeys++;
    const labels = (statements.get(id) ?? "").matchAll(/(?<![\p{L}\d_])(\p{L})\)/gu);
    const shown = new Set(Array.from(labels, (m) => m[1]?.toLowerCase()));
    expect([id, key.expected.every((e) => shown.has(e.toLowerCase()))]).toEqual([id, true]);
  }
  expect(letterKeys > 0).toBe(true);
});

function hasRubric(key: Extract<AnswerKey, { check_type: "per_item" }>): boolean {
  return Object.values(key.items).some((item) => item.type === "rubric");
}

/** The key written as a student's free text: labels `a)`, `(1)`, `S1 :` for per_item keys. */
function asAttempt(key: AnswerKey): string {
  if (key.check_type !== "per_item") return asText(key);
  const labelled = new Map<string, string[]>();
  const unlabelled: ItemCheck[] = [];
  for (const [id, item] of Object.entries(key.items)) {
    const m = /^([a-z])(?:(\d+)|_([A-Z]\d+)|_\w+)?$/.exec(id);
    if (!m?.[1]) {
      unlabelled.push(item);
      continue;
    }
    const sub = m[2] ? `(${m[2]}) ` : m[3] ? `${m[3]} : ` : "";
    labelled.set(m[1], [...(labelled.get(m[1]) ?? []), `${sub}${asText(item)}`]);
  }
  // A JSON object first: the checker takes the text left after it for the other unlabelled items.
  unlabelled.sort((a, b) => Number(b.type === "json_schema") - Number(a.type === "json_schema"));
  return [
    ...unlabelled.map(asText),
    ...[...labelled].map(([label, parts]) => `${label}) ${parts.join(", ")}`),
  ].join(" ");
}

function asText(check: AnswerKey | ItemCheck): string {
  const type = "check_type" in check ? check.check_type : check.type;
  if (type === "rubric" || !("expected" in check)) return "à juger.";
  const { expected } = check;
  if (typeof expected === "string") return expected;
  if (typeof expected === "number")
    return `${expected}${"unit" in check && check.unit ? ` ${check.unit}` : ""}`;
  if (Array.isArray(expected)) return expected.join(type === "set" ? ", " : "\n");
  return JSON.stringify(expected);
}
