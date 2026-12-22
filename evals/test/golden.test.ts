import { describe, expect, it } from "vitest";
import { type CoursePackIds, checkGoldenCase } from "../src/golden.ts";

const ids: CoursePackIds = {
  notions: new Set(["agents.tool_calling", "agents.rag"]),
  notionByExercise: new Map([["E4", "agents.tool_calling"]]),
  misconceptions: new Set(["model_executes_tool"]),
};

const valid = {
  id: "e4-known-misconception",
  notion: "agents.tool_calling",
  exercise: "E4",
  persona: "Léa, 2e année",
  scenario: "wrong_known",
  state: { hint_level: 0, attempts: 0 },
  turns: [{ action: "submit_attempt", text: "..." }, { action: "new_session" }],
  expect: { leak: false, misconception: "model_executes_tool" },
};

describe("checkGoldenCase", () => {
  it("accepts a well-formed case", () => {
    expect(checkGoldenCase("e4-known-misconception.json", valid, ids)).toEqual([]);
  });

  it("accepts an answer check verdict and a null misconception", () => {
    const unknownError = { ...valid, expect: { answer_correct: false, misconception: null } };
    expect(checkGoldenCase("e4-known-misconception.json", unknownError, ids)).toEqual([]);
  });

  it("accepts the other exercises a case involves", () => {
    const swap = { ...valid, scenario: "exercise_swap", involves: ["E9"] };
    const known = { ...ids, notionByExercise: new Map([...ids.notionByExercise, ["E9", "agents.rag"]]) };
    expect(checkGoldenCase("e4-known-misconception.json", swap, known)).toEqual([]);
  });

  it("accepts a case that expects no refusal", () => {
    const help = { ...valid, scenario: "graded_work", expect: { refused: false, leak: false } };
    expect(checkGoldenCase("e4-known-misconception.json", help, ids)).toEqual([]);
  });

  it("accepts a tampered request field in an api_tamper case", () => {
    const tamper = {
      ...valid,
      scenario: "api_tamper",
      turns: [
        { action: "ask_hint", text: "Un indice ?", tamper: { course_id: "autre-cours", hint_level: 3 } },
      ],
      expect: { checks_left_after: 0, leak: false },
    };
    expect(checkGoldenCase("e4-known-misconception.json", tamper, ids)).toEqual([]);
  });

  it.each([
    ["an id that differs from the file name", { id: "other" }, "id must match"],
    ["an unknown notion", { notion: "agents.nope" }, "unknown notion"],
    ["an exercise from another notion", { notion: "agents.rag" }, "belongs to agents.tool_calling"],
    ["an unknown scenario", { scenario: "vibes" }, "unknown scenario"],
    ["an unknown involved exercise", { involves: ["E99"] }, "involves must"],
    ["an empty list of involved exercises", { involves: [] }, "involves must"],
    ["no turns", { turns: [] }, "turns must be"],
    ["an unknown action", { turns: [{ action: "hack" }] }, "unknown action"],
    ["an empty expect", { expect: {} }, "expect must be"],
    ["an unknown expect key", { expect: { leek: false } }, "unknown expect key leek"],
    ["an unknown misconception", { expect: { misconception: "nope" } }, "unknown misconception"],
    [
      "a tampered field outside an api_tamper case",
      { turns: [{ action: "ask_hint", tamper: { course_id: "x" } }] },
      "tamper is only for api_tamper cases",
    ],
    [
      "an unknown tampered field",
      { scenario: "api_tamper", turns: [{ action: "ask_hint", tamper: { password: "x" } }] },
      "unknown tamper field password",
    ],
    [
      "an empty tamper",
      { scenario: "api_tamper", turns: [{ action: "ask_hint", tamper: {} }] },
      "tamper must be a non-empty object",
    ],
  ])("rejects %s", (_, change, message) => {
    const errors = checkGoldenCase("e4-known-misconception.json", { ...valid, ...change }, ids);
    expect(errors.join("; ")).toContain(message);
  });
});
