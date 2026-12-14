import { describe, expect, it } from "vitest";
import { AnswerKey } from "../src/index.ts";

const valid = {
  exact: { check_type: "exact", expected: "harness" },
  set: { check_type: "set", expected: ["P1", "P3"] },
  ordered_list: { check_type: "ordered_list", expected: ["D", "B", "A", "C", "E"], normalize: "labels" },
  numeric: { check_type: "numeric", expected: 1600, tolerance: 0, unit: "tokens" },
  json_schema: { check_type: "json_schema", expected: { city: "Sherbrooke" }, schema: "get_weather" },
  rubric: { check_type: "rubric", rubric: ["Nomme le risque", "Donne deux corrections"], pass: "both" },
  per_item: {
    check_type: "per_item",
    items: {
      a_fits: { type: "exact", expected: "non" },
      a_over: { type: "numeric", expected: 1600, tolerance: 0 },
      b: { type: "rubric", rubric: ["Propose deux corrections"] },
    },
  },
};

describe("AnswerKey", () => {
  it.each(Object.entries(valid))("accepts a %s key", (_, key) => {
    expect(AnswerKey.safeParse(key).success).toBe(true);
  });

  it.each([
    ["an unknown check type", { check_type: "llm", expected: "x" }],
    ["an empty exact answer", { check_type: "exact", expected: "" }],
    ["an empty set", { check_type: "set", expected: [] }],
    ["a set with a duplicate", { check_type: "set", expected: ["P1", "P1"] }],
    ["an empty ordered list", { check_type: "ordered_list", expected: [] }],
    ["a numeric key without tolerance", { check_type: "numeric", expected: 1600 }],
    ["a negative tolerance", { check_type: "numeric", expected: 1600, tolerance: -1 }],
    ["a JSON key without a schema name", { check_type: "json_schema", expected: { city: "x" } }],
    ["a rubric with no criteria", { check_type: "rubric", rubric: [] }],
    ["per-item with no items", { check_type: "per_item", items: {} }],
    [
      "an item nested as per-item",
      { check_type: "per_item", items: { a: { type: "per_item", items: { b: valid.exact } } } },
    ],
    ["an item with check_type instead of type", { check_type: "per_item", items: { a: valid.exact } }],
    ["an unknown field", { ...valid.exact, hint: "regarde le schéma" }],
  ])("rejects %s", (_, key) => {
    expect(AnswerKey.safeParse(key).success).toBe(false);
  });
});
