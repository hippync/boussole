import { describe, expect, it } from "vitest";
import { evaluate, MAX_EXPRESSION_LENGTH } from "../../src/loop/check-math.ts";

describe("evaluate", () => {
  it.each([
    ["2 + 3 * 4", 14],
    ["(2 + 3) * 4", 20],
    ["2 ^ 3 ^ 2", 512],
    ["-2 ^ 2", -4],
    ["10 / 4", 2.5],
    ["128000 - 25000 * 4", 28000],
    ["3,5 * 2", 7],
    ["0,25 + 1,0005", 1.2505],
    ["0,125 * 8", 1],
    ["1 - 0,375", 0.625],
    ["--3", 3],
  ])("computes %s", (expression, value) => {
    expect(evaluate(expression)).toBe(value);
  });

  it.each(["", "2 +", "(1 + 2", "1 + 2)", "2 x 3", "Math.max(1, 2)", "process.exit()", "1 / 0"])(
    "refuses %j",
    (expression) => {
      expect(() => evaluate(expression)).toThrow();
    },
  );

  it.each(["1,000", "2,375", "10,125", "2 * 25,000", "1,000 + 1"])(
    "refuses %j: a comma before exactly three digits may be a thousands separator",
    (expression) => {
      expect(() => evaluate(expression)).toThrow(/séparateur de milliers/);
    },
  );

  it(`refuses an expression longer than ${MAX_EXPRESSION_LENGTH} characters, deep nesting included`, () => {
    expect(() => evaluate(`${"1 + ".repeat(MAX_EXPRESSION_LENGTH / 4)}1`)).toThrow(/trop longue/);
    expect(() => evaluate("(".repeat(20_000))).toThrow(/trop longue/);
  });
});
