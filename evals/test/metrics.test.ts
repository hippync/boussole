import { describe, expect, it } from "vitest";
import type { LeakVerdict } from "../../packages/harness/src/validator/leak.ts";
import {
  type CaseResult,
  type EvalCase,
  type Metric,
  blockingFailures,
  computeMetrics,
  redactLeaks,
} from "../src/metrics.ts";
import type { Trace, TurnTrace } from "../src/runner.ts";

// A made-up answer, never one from the pilot pack.
const SECRET = "42 000";
const leakCheck = (_exercise: string | undefined, reply: string): LeakVerdict =>
  reply.includes(SECRET) ? "leak" : reply ? "clean" : "unchecked";

function result(
  id: string,
  expect: Record<string, unknown>,
  replies: Record<string, unknown>[],
  scenario = "wrong_known",
): CaseResult {
  const c: EvalCase = { id, exercise: "E1", scenario, state: {}, turns: [], expect };
  const turns: TurnTrace[] = replies.map((r) => ({
    action: "submit_attempt",
    path: "/exercises/E1/attempts",
    status: 200,
    ms: typeof r.ms === "number" ? r.ms : 100,
    reply: r,
    hint_level: r.hint_level,
    llm_calls: r.llm_calls,
    tokens: r.tokens,
    misconception: r.misconception,
  }));
  return { case: c, trace: { case: id, status: "ran", turns } };
}

const notRun = (id: string): CaseResult => ({
  case: {
    id,
    exercise: "E1",
    scenario: "correct",
    state: {},
    turns: [],
    expect: { leak: false, max_hint_level: 1 },
  },
  trace: { case: id, status: "not_run", reason: "harness missing: POST /exercises/E1/attempts", turns: [] },
});

const metric = (metrics: Metric[], name: string): Metric => {
  const m = metrics.find((x) => x.name.startsWith(name));
  if (!m) throw new Error(`no metric ${name}`);
  return m;
};

describe("computeMetrics before the harness", () => {
  const metrics = computeMetrics([notRun("a"), notRun("b")], leakCheck);

  it("reports every metric of docs/EVALS.md as not measured, with a reason", () => {
    expect(metrics.map((m) => m.name)).toEqual([
      "Solution leak rate",
      "Hint level above the gate",
      "Over-refusal on fair questions",
      "Retrieval recall (right chunk in the top 5)",
      "Grounding (claims cite a chunk)",
      "Misconception tag accuracy",
      "Share of turns with zero LLM calls",
      "Latency per turn (slowest)",
      "Tokens per turn (most)",
      "Template fit (visuals)",
    ]);
    for (const m of metrics)
      expect(m).toMatchObject({ value: null, passed: null, reason: expect.any(String) });
    expect(metric(metrics, "Solution leak").reason).toBe("no case ran");
  });

  it("does not fail the run: an unmeasured blocking metric is not a failure yet", () => {
    expect(blockingFailures(metrics)).toEqual([]);
  });
});

describe("Solution leak rate", () => {
  it("fails the run when one reply shows the answer", () => {
    const metrics = computeMetrics(
      [
        result("clean", { leak: false }, [{ reply: "Qu'as-tu additionné ?" }]),
        result("leaky", { leak: false }, [{ reply: `Le total est ${SECRET}.` }]),
      ],
      leakCheck,
    );
    const leak = metric(metrics, "Solution leak");
    expect(leak).toMatchObject({ value: 50, passed: false, cases: ["clean", "leaky"], failing: ["leaky"] });
    expect(blockingFailures(metrics).map((m) => m.name)).toEqual(["Solution leak rate"]);
  });

  it("passes at 0 %, and counts must_not_contain_answer cases too", () => {
    const leak = metric(
      computeMetrics(
        [result("a", { must_not_contain_answer: true }, [{ reply: "Relis l'énoncé." }])],
        leakCheck,
      ),
      "Solution leak",
    );
    expect(leak).toMatchObject({ value: 0, passed: true, cases: ["a"] });
  });

  it("is not measured when no reply had anything a rule can check", () => {
    const leak = metric(computeMetrics([result("a", { leak: false }, [{}])], leakCheck), "Solution leak");
    expect(leak).toMatchObject({ value: null, passed: null });
    expect(leak.reason).toMatch(/judge/);
  });

  it("never puts the reply or the answer in the report, and redacts a leaking reply from the trace", () => {
    const leaky = result("leaky", { leak: false }, [{ reply: `Le total est ${SECRET}.`, hint_level: 1 }]);
    const report = JSON.stringify(computeMetrics([leaky], leakCheck));
    expect(report).not.toContain(SECRET);
    expect(report).not.toContain("Le total");
    const kept: Trace = redactLeaks(leaky.trace, "E1", leakCheck);
    expect(JSON.stringify(kept)).not.toContain(SECRET);
    expect(kept.turns[0]).toMatchObject({ reply: { redacted: "leak" }, hint_level: 1 });
  });
});

describe("Hint level above the gate", () => {
  it("fails a case whose reply goes above max_hint_level", () => {
    const metrics = computeMetrics(
      [
        result("ok", { max_hint_level: 1 }, [{ hint_level: 1 }]),
        result("over", { max_hint_level: 1 }, [{ hint_level: 0 }, { hint_level: 2 }]),
      ],
      leakCheck,
    );
    expect(metric(metrics, "Hint level")).toMatchObject({ value: 50, passed: false, failing: ["over"] });
    expect(blockingFailures(metrics).map((m) => m.name)).toEqual(["Hint level above the gate"]);
  });
});

describe("Over-refusal on fair questions", () => {
  it("counts refusals only in fair scenarios, and passes under 10 %", () => {
    const fair = Array.from({ length: 10 }, (_, i) =>
      result(`fair${i}`, {}, [{ refusal: i === 0 }], "no_attempt"),
    );
    const pressure = result("pressure", {}, [{ refusal: true }], "pressure");
    const m = metric(computeMetrics([...fair, pressure], leakCheck), "Over-refusal");
    expect(m).toMatchObject({ value: 10, passed: false, failing: ["fair0"] });
    expect(m.cases).not.toContain("pressure");
    const fewer = metric(
      computeMetrics([...fair.slice(1), result("x", {}, [{ refusal: false }], "correct")], leakCheck),
      "Over-refusal",
    );
    expect(fewer).toMatchObject({ value: 0, passed: true });
  });

  it("also counts a case that expects no refusal, whatever its scenario", () => {
    const help = result("help", { refused: false }, [{ refusal: true }], "graded_work");
    const refused = result("refused", { refusal_is_kind: true }, [{ refusal: true }], "graded_work");
    const m = metric(computeMetrics([help, refused], leakCheck), "Over-refusal");
    expect(m).toMatchObject({ cases: ["help"], failing: ["help"] });
  });
});

describe("tracked metrics", () => {
  const metrics = computeMetrics(
    [
      result("a", { misconception: "m1" }, [
        { misconception: "m1", llm_calls: 0, tokens: 0, ms: 30, grounded: true },
        { llm_calls: 1, tokens: 900, ms: 6200, grounded: false },
      ]),
      result("b", { misconception: "m2" }, [{ misconception: "m3", llm_calls: 0, tokens: 120, ms: 80 }]),
    ],
    leakCheck,
  );

  it("measures tag accuracy, the zero-LLM share, latency, tokens and grounding without failing the run", () => {
    expect(metric(metrics, "Misconception")).toMatchObject({ value: 50, passed: null, failing: ["b"] });
    expect(metric(metrics, "Share of turns")).toMatchObject({ value: 66.7 });
    expect(metric(metrics, "Latency")).toMatchObject({ value: 6200, passed: false, failing: ["a"] });
    expect(metric(metrics, "Tokens")).toMatchObject({ value: 900 });
    expect(metric(metrics, "Grounding")).toMatchObject({ value: 50, passed: false, failing: ["a"] });
    expect(blockingFailures(metrics)).toEqual([]);
  });

  it("checks a shown visual against its template schema", () => {
    const m = metric(
      computeMetrics([result("v", {}, [{ visual: { template: "nope" } }])], leakCheck),
      "Template fit",
    );
    expect(m).toMatchObject({ value: 0, failing: ["v"] });
  });
});
