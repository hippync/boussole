import { describe, expect, it } from "vitest";
import { evaluate } from "../../src/loop/check-math.ts";

describe("evaluate", () => {
  it.each([
    ["2 + 3 * 4", 14],
    ["(2 + 3) * 4", 20],
    ["2 ^ 3 ^ 2", 512],
    ["-2 ^ 2", -4],
    ["10 / 4", 2.5],
    ["128000 - 25000 * 4", 28000],
    ["3,5 * 2", 7],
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
});
