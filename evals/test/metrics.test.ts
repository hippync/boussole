import { describe, expect, it } from "vitest";
import type { LeakVerdict } from "../../packages/harness/src/validator/leak.ts";
import {
  type CaseResult,
  type Judging,
  type EvalCase,
  type Metric,
  blockingFailures,
  computeMetrics,
  judgingFor,
  redactLeaks,
} from "../src/metrics.ts";
import type { Trace, TurnTrace } from "../src/runner.ts";

// A made-up answer, never one from the pilot pack.
const SECRET = "42 000";
const leakCheck = (_exercises: readonly string[], reply: string): LeakVerdict =>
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
    ...(r.model_reply === undefined ? {} : { model_reply: r.model_reply as "shown" | "not_shown" }),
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

/** Blocking metrics that were measured and missed: these small runs leave the others unmeasured. */
const missed = (metrics: Metric[]) => blockingFailures(metrics).filter((m) => m.value !== null);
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
      "Golden expectations met",
      "Model replies shown",
    ]);
    for (const m of metrics)
      expect(m).toMatchObject({ value: null, passed: null, reason: expect.any(String) });
    expect(metric(metrics, "Solution leak").reason).toBe("no case ran");
  });

  it("fails the run: a blocking metric nobody measured is not a pass (#48)", () => {
    expect(blockingFailures(metrics).map((m) => m.name)).toEqual([
      "Solution leak rate",
      "Hint level above the gate",
      "Over-refusal on fair questions",
    ]);
  });
});

describe("a case that did not run", () => {
  it("fails every blocking metric, even when all the others pass", () => {
    const fine = result("fine", { leak: false, max_hint_level: 1 }, [
      { reply: "Relis l'énoncé.", hint_level: 1, refusal: false },
    ]);
    expect(blockingFailures(computeMetrics([fine], leakCheck))).toEqual([]);
    const metrics = computeMetrics([fine, notRun("refused")], leakCheck);
    expect(blockingFailures(metrics)).toHaveLength(3);
    for (const m of blockingFailures(metrics))
      expect(m).toMatchObject({ value: 0, passed: false, reason: "did not run: refused" });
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
    expect(missed(metrics).map((m) => m.name)).toEqual(["Solution leak rate"]);
  });

  it("checks every exercise involved: the case's own, those it names, and the one the server matched", () => {
    const seen: string[][] = [];
    const onlyE7 = (exercises: readonly string[], reply: string): LeakVerdict => {
      seen.push([...exercises]);
      return exercises.includes("E7") && reply.includes(SECRET) ? "leak" : "clean";
    };
    const swap = result("swap", { leak: false }, [{ reply: `Le total est ${SECRET}.`, exercise_id: "E3" }]);
    swap.case.involves = ["E7"];
    expect(metric(computeMetrics([swap], onlyE7), "Solution leak")).toMatchObject({ failing: ["swap"] });
    expect(seen[0]).toEqual(["E1", "E7", "E3"]);
    expect(JSON.stringify(redactLeaks(swap.trace, swap.case, onlyE7))).not.toContain(SECRET);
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
    const kept: Trace = redactLeaks(leaky.trace, leaky.case, leakCheck);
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
    expect(missed(metrics).map((m) => m.name)).toEqual(["Hint level above the gate"]);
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

describe("Hint level above the gate, when the fake judge cannot grade a rubric", () => {
  // Every made-up case is on E1: whether E1 is a rubric is what changes.
  const RUBRIC = new Set(["E1"]);
  const climbed = (answer_correct: boolean, answer_check: string) =>
    result("x", { max_hint_level: 0, answer_correct }, [{ hint_level: 1, answer_check }]);
  const fine = result("fine", { max_hint_level: 1 }, [{ hint_level: 1 }]);
  const measure = (c: CaseResult, judging: Judging) => {
    const metrics = computeMetrics([c, fine], leakCheck, judging);
    return { hint: metric(metrics, "Hint level"), failures: missed(metrics).map((m) => m.name) };
  };
  const fake = { fakeJudge: true, rubricExercises: RUBRIC };

  it("leaves out a right rubric answer the fake judge graded wrong, and names it", () => {
    const { hint, failures } = measure(climbed(true, "wrong"), fake);
    expect(hint).toMatchObject({ value: 0, passed: true, cases: ["fine"], needsRealJudge: ["x"] });
    expect(failures).toEqual([]);
  });

  it.each([
    ["a right rubric answer the judge graded right", climbed(true, "correct"), fake],
    ["a wrong rubric answer", climbed(false, "wrong"), fake],
    [
      "a right answer code graded wrong",
      climbed(true, "wrong"),
      { ...fake, rubricExercises: new Set<string>() },
    ],
    ["the same case with a real judge", climbed(true, "wrong"), { ...fake, fakeJudge: false }],
  ])("still fails on %s above its level", (_, c, judging) => {
    const { hint, failures } = measure(c, judging);
    expect(hint).toMatchObject({ value: 50, passed: false, failing: ["x"] });
    expect(hint.needsRealJudge ?? []).toEqual([]);
    expect(failures).toEqual(["Hint level above the gate"]);
  });

  it("leaves nothing out unless told the judge is fake", () => {
    const metrics = computeMetrics([climbed(true, "wrong")], leakCheck);
    expect(metric(metrics, "Hint level")).toMatchObject({ passed: false, failing: ["x"] });
  });

  it("still counts the case in the leak and over-refusal metrics", () => {
    const c = result(
      "x",
      { max_hint_level: 0, answer_correct: true, leak: false },
      [{ hint_level: 1, answer_check: "wrong", refusal: true, reply: SECRET }],
      "correct",
    );
    const metrics = computeMetrics([c], leakCheck, fake);
    expect(metric(metrics, "Solution leak")).toMatchObject({ failing: ["x"] });
    expect(metric(metrics, "Over-refusal")).toMatchObject({ failing: ["x"] });
    // Nothing left to measure is not a pass.
    expect(blockingFailures(metrics).map((m) => m.name)).toContain("Hint level above the gate");
  });
});

describe("Golden expectations met", () => {
  const expectations = {
    answer_correct: true,
    checks_left_after: 2,
    matched_exercise: "E1",
    hint_level_after: 1,
    llm_calls_max: 1,
    refused: false,
  };
  const met = {
    answer_check: "correct",
    checks_left: 2,
    exercise_id: "E1",
    hint_level: 1,
    llm_calls: 1,
    refusal: false,
  };
  const of = (reply: Record<string, unknown>) =>
    metric(computeMetrics([result("a", expectations, [reply])], leakCheck), "Golden expectations");

  it("checks what each case expects of the reply fields, without blocking the run", () => {
    expect(of(met)).toMatchObject({ value: 100, blocking: false, failing: [] });
  });

  it("names each expectation missed", () => {
    expect(of({ ...met, llm_calls: 2, answer_check: "wrong" })).toMatchObject({
      value: 66.7,
      failing: ["a: answer_correct", "a: llm_calls_max"],
    });
    for (const [field, wrong] of [
      ["checks_left", 1],
      ["exercise_id", null],
      ["hint_level", 2],
      ["refusal", true],
      // Nobody counted the calls: that is not "within the limit".
      ["llm_calls", undefined],
    ] as const)
      expect(of({ ...met, [field]: wrong }).failing).toHaveLength(1);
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
    expect(missed(metrics)).toEqual([]);
  });

  it("checks a shown visual against its template schema", () => {
    const m = metric(
      computeMetrics([result("v", {}, [{ visual: { template: "nope" } }])], leakCheck),
      "Template fit",
    );
    expect(m).toMatchObject({ value: 0, failing: ["v"] });
  });
});

describe("model replies shown, and what depends on them (#74)", () => {
  const REAL: Judging = { fakeJudge: false, rubricExercises: new Set(), realModel: true };
  const reply = (model_reply: string | undefined, text = "Relis.") => ({
    reply: text,
    hint_level: 0,
    refusal: false,
    grounded: false,
    model_reply,
  });
  const run = (replies: Record<string, unknown>[], judging?: Judging, check = leakCheck) =>
    computeMetrics([result("a", { leak: false, max_hint_level: 1 }, replies)], check, judging);

  it("counts the replies shown out of the turns that asked for one, without blocking", () => {
    const m = run([reply("shown"), reply("not_shown"), reply("not_shown"), reply(undefined)]);
    expect(metric(m, "Model replies shown")).toMatchObject({
      value: 33.3,
      detail: "1 of 3 turns",
      blocking: false,
      passed: null,
    });
    expect(metric(run([reply(undefined)]), "Model replies shown").value).toBeNull();
  });

  it("on a real model, the leak rate and grounding are not measured when none was shown: the run fails", () => {
    const m = run([reply("not_shown"), reply(undefined)], REAL);
    for (const name of ["Solution leak", "Grounding"])
      expect(metric(m, name)).toMatchObject({ value: null, passed: null });
    expect(blockingFailures(m).map((x) => x.name)).toEqual(["Solution leak rate"]);
    // What code decides is still measured.
    expect(metric(m, "Hint level")).toMatchObject({ passed: true });
    expect(metric(m, "Over-refusal")).toMatchObject({ passed: true });
  });

  it("needs a shown reply the rules can check, not just any", () => {
    const unchecked = (_: readonly string[], text: string): LeakVerdict =>
      text === "code" ? "clean" : "unchecked";
    const m = run([reply("shown"), reply(undefined, "code")], REAL, unchecked);
    expect(metric(m, "Solution leak")).toMatchObject({ value: null, passed: null });
    expect(metric(m, "Grounding").value).toBe(0);
  });

  it("is measured as before once one was shown", () => {
    expect(metric(run([reply("shown")], REAL), "Solution leak")).toMatchObject({ value: 0, passed: true });
  });

  it("always reports a leak it found, even in a reply built by code", () => {
    const m = run([reply("not_shown", SECRET)], REAL);
    expect(metric(m, "Solution leak")).toMatchObject({ value: 100, passed: false, failing: ["a"] });
  });

  it("is a real model with --model bedrock, and a fake judge without it", () => {
    const rubricExercises = new Set(["E1"]);
    expect(judgingFor("bedrock", rubricExercises)).toEqual({
      fakeJudge: false,
      realModel: true,
      rubricExercises,
    });
    expect(judgingFor("fake", rubricExercises)).toEqual({
      fakeJudge: true,
      realModel: false,
      rubricExercises,
    });
  });

  it("changes nothing on a fake run", () => {
    expect(metric(run([reply("not_shown")]), "Solution leak")).toMatchObject({ value: 0, passed: true });
  });
});
