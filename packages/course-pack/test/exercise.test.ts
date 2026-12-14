import { describe, expect, it } from "vitest";
import { Exercise } from "../src/index.ts";

const valid = {
  id: "E5",
  notion: "agents.tool_calling",
  check_type: "ordered_list",
  misconceptions: ["model_executes_tool"],
  max_checks: 5,
  source: "hors_cours",
};

describe("Exercise", () => {
  it.each(["exact", "set", "ordered_list", "numeric", "json_schema", "per_item", "rubric"])(
    "accepts check type %s",
    (check_type) => {
      expect(Exercise.safeParse({ ...valid, check_type }).success).toBe(true);
    },
  );

  it.each([
    ["an unknown check type", { ...valid, check_type: "llm" }],
    ["a missing check type", { ...valid, check_type: undefined }],
    ["no notion", { ...valid, notion: undefined }],
    ["zero checks allowed", { ...valid, max_checks: 0 }],
    ["a fractional check count", { ...valid, max_checks: 2.5 }],
    ["an unknown source", { ...valid, source: "web" }],
    ["an unknown field", { ...valid, answer: "D B A C E" }],
  ])("rejects %s", (_, exercise) => {
    expect(Exercise.safeParse(exercise).success).toBe(false);
  });
});
