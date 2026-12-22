import { describe, expect, it } from "vitest";
import type { TurnFacts } from "../../packages/harness/src/turn/index.ts";
import { reasonsOf } from "../src/reasons.ts";

const facts: TurnFacts = {
  rejected: [],
  judgeFailures: [],
  notChecked: null,
  budgetSpent: false,
  notAsked: null,
  replyFailed: null,
  calls: [],
};

describe("reasonsOf", () => {
  it("names what stopped a reply and lists the calls, in the order of the turn", () => {
    expect(
      reasonsOf({
        ...facts,
        rejected: [["schema"], ["chunks", "judge"]],
        judgeFailures: [{ use: "reply", failure: "timeout" }],
        budgetSpent: true,
        calls: [
          { name: "embedding", ms: 90, end: "done" },
          { name: "loop-9", ms: 1200, end: "stop" },
          { name: "judge-9", ms: 2000, end: "cut" },
        ],
      }),
    ).toBe(
      "try 1 failed schema; try 2 failed chunks, judge; judge (reply): timeout; time budget spent; " +
        "calls: embedding 90 ms done, loop-9 1200 ms stop, judge-9 2000 ms cut",
    );
  });

  it("says why an attempt was not checked, or the model not asked", () => {
    expect(reasonsOf({ ...facts, notChecked: "judge_failed", notAsked: "too_little_time" })).toBe(
      "attempt not checked: judge_failed; model not asked: too_little_time",
    );
  });

  it("says what failed once the model was asked", () => {
    expect(reasonsOf({ ...facts, replyFailed: "database" })).toBe("reply failed: database");
  });

  it("is empty when there is nothing to say", () => expect(reasonsOf(facts)).toBe(""));
});
