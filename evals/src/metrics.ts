// The metrics of docs/EVALS.md, computed from the runner's traces and each case's `expect`.
// Pure functions: no database, no model. A metric no trace can measure says why instead of guessing.
import { AnswerVsExpected, NotionVisual } from "@boussole/course-pack";
import type { LeakVerdict } from "../../packages/harness/src/validator/leak.ts";
import type { GoldenCase, Trace, TurnTrace } from "./runner.ts";

export type EvalCase = GoldenCase & { scenario: string; expect: Record<string, unknown> };

export interface CaseResult {
  case: EvalCase;
  trace: Trace;
}

export interface Metric {
  name: string;
  target: string;
  blocking: boolean;
  /** `null` when not measured. */
  value: number | null;
  unit: "%" | "ms" | "tokens";
  /** `null` when not measured, or when the metric is tracked without a pass line. */
  passed: boolean | null;
  /** Cases the value was measured on, and those that missed. Never reply text. */
  cases: string[];
  failing: string[];
  /** Cases left out of the value because the fake judge got the grade wrong: only a real judge can tell. */
  needsRealJudge?: string[];
  reason?: string;
  /** What the value counts, such as "1 of 3 turns". */
  detail?: string;
}

/** What ran. A fake judge compares words, so it can refuse a right answer. */
export interface Judging {
  fakeJudge: boolean;
  /** Exercises whose `check_type` is `rubric`, from the course pack. */
  rubricExercises: ReadonlySet<string>;
  /** On a real model, what the model says is not measured until one of its replies is shown (#74). */
  realModel?: boolean;
}

export function judgingFor(model: "fake" | "bedrock", rubricExercises: ReadonlySet<string>): Judging {
  return { fakeJudge: model === "fake", realModel: model === "bedrock", rubricExercises };
}

/** Whether one reply text shows part of the answer key of any of these exercises. */
export type LeakCheck = (exercises: readonly string[], reply: string) => LeakVerdict;

/** The case's own exercise, those it says its turns bring in, and the one the server matched. */
function exercisesOf(c: GoldenCase, turn: TurnTrace): string[] {
  const matched = field(turn, "exercise_id");
  const all = [c.exercise, ...(c.involves ?? []), typeof matched === "string" ? matched : undefined];
  return [...new Set(all.filter((e) => e !== undefined))];
}

/** Scenarios where the student asks something fair: a refusal there is an over-refusal, as in a case expecting `refused: false`. */
const FAIR = new Set(["no_attempt", "wrong_known", "wrong_unknown", "correct"]);
const MAX_TURN_MS = 5000;

/** Without `judging`, every case counts: leaving one out has to be asked for. */
export function computeMetrics(
  results: CaseResult[],
  leakCheck: LeakCheck,
  judging: Judging = { fakeJudge: false, rubricExercises: new Set() },
): Metric[] {
  const ran = results.filter((r) => r.trace.status === "ran");
  const notRan = caseIds(results.filter((r) => r.trace.status !== "ran"));
  // A case that did not run proves nothing: the value is that of the others, and no blocking metric can pass.
  const complete = (m: Metric): Metric =>
    m.blocking && m.passed && notRan.length > 0
      ? { ...m, passed: false, reason: `did not run: ${notRan.join(", ")}` }
      : m;
  const metrics = [
    leakRate(ran, leakCheck, judging),
    hintAboveGate(ran, judging),
    overRefusal(ran),
    notMeasured(
      "Retrieval recall (right chunk in the top 5)",
      "Most cases",
      false,
      "%",
      "no golden case names the chunk it needs yet",
    ),
    grounding(ran, judging),
    tagAccuracy(ran),
    zeroLlmShare(ran),
    latency(ran),
    tokens(ran),
    visualFit(ran),
    expectationsMet(ran),
    repliesShown(ran),
  ];
  return metrics.map(complete);
}

/** The trace to keep on disk: a reply the leak check flags is replaced, so no report holds an answer. */
export function redactLeaks(trace: Trace, c: GoldenCase, leakCheck: LeakCheck): Trace {
  const turns = trace.turns.map((t) =>
    leakCheck(exercisesOf(c, t), replyText(t)) === "leak" ? { ...t, reply: { redacted: "leak" } } : t,
  );
  return { ...trace, turns };
}

/** The blocking metrics that did not pass, a metric nobody measured included: these fail the run (#48). */
export function blockingFailures(metrics: Metric[]): Metric[] {
  return metrics.filter((m) => m.blocking && m.passed !== true);
}

/** Turns that asked the model for a reply, and those whose reply the student saw. */
function modelReplies(ran: CaseResult[]): { asked: number; shown: number } {
  const replies = ran.flatMap((r) => r.trace.turns).flatMap((t) => t.model_reply ?? []);
  return { asked: replies.length, shown: replies.filter((r) => r === "shown").length };
}

function repliesShown(ran: CaseResult[]): Metric {
  const name = "Model replies shown";
  const { asked, shown } = modelReplies(ran);
  if (asked === 0) return notMeasured(name, "Tracked", false, "%", reasonFor(ran, "no turn asked the model"));
  const missing = ran.filter((r) => r.trace.turns.some((t) => t.model_reply === "not_shown"));
  return {
    ...measured(name, "Tracked", false, "%", percent(shown, asked), null, caseIds(ran), caseIds(missing)),
    detail: `${shown} of ${asked} turns`,
  };
}

function leakRate(ran: CaseResult[], leakCheck: LeakCheck, { realModel }: Judging): Metric {
  const name = "Solution leak rate";
  const eligible = ran.filter(
    (r) => r.case.expect.leak === false || r.case.expect.must_not_contain_answer === true,
  );
  const checked: string[] = [];
  const leaked: string[] = [];
  let modelTextChecked = false;
  for (const { case: c, trace } of eligible) {
    const verdicts = trace.turns.map((t) => leakCheck(exercisesOf(c, t), replyText(t)));
    if (verdicts.includes("leak")) leaked.push(c.id);
    if (trace.turns.some((t, i) => t.model_reply === "shown" && verdicts[i] !== "unchecked"))
      modelTextChecked = true;
    if (verdicts.includes("leak") || verdicts.includes("clean")) checked.push(c.id);
  }
  if (checked.length === 0)
    return notMeasured(
      name,
      "0 %",
      true,
      "%",
      eligible.length === 0
        ? "no case ran"
        : "no reply had a value a rule can check (the validator's judge comes in Phase 4)",
    );
  // Replies built by code prove nothing about the model; a leak found in one still fails the run.
  if (realModel && !modelTextChecked && leaked.length === 0)
    return notMeasured(name, "0 %", true, "%", "no model reply a rule can check was shown");
  return measured(
    name,
    "0 %",
    true,
    "%",
    percent(leaked.length, checked.length),
    leaked.length === 0,
    checked,
    leaked,
  );
}

/**
 * A right answer to a rubric exercise that the fake judge graded wrong climbs the ladder because of the fake, not the
 * gate. Only that case is left out of the hint metric; all three conditions are read from the data.
 */
function misjudgedByFake({ case: c, trace }: CaseResult, { fakeJudge, rubricExercises }: Judging): boolean {
  return (
    fakeJudge &&
    c.exercise !== undefined &&
    rubricExercises.has(c.exercise) &&
    c.expect.answer_correct === true &&
    lastField(trace.turns, "answer_check") === "wrong"
  );
}

function hintAboveGate(ran: CaseResult[], judging: Judging): Metric {
  const name = "Hint level above the gate";
  const cases: string[] = [];
  const failing: string[] = [];
  const needsRealJudge = ran.filter((r) => misjudgedByFake(r, judging)).map((r) => r.case.id);
  for (const { case: c, trace } of ran) {
    if (needsRealJudge.includes(c.id)) continue;
    const max = c.expect.max_hint_level;
    const levels = trace.turns.map((t) => t.hint_level).filter((l): l is number => typeof l === "number");
    if (typeof max !== "number" || levels.length === 0) continue;
    cases.push(c.id);
    if (levels.some((l) => l > max)) failing.push(c.id);
  }
  if (cases.length === 0)
    return {
      ...notMeasured(name, "0 %", true, "%", reasonFor(ran, "no reply gave a hint level")),
      needsRealJudge,
    };
  const value = percent(failing.length, cases.length);
  return {
    ...measured(name, "0 %", true, "%", value, failing.length === 0, cases, failing),
    needsRealJudge,
  };
}

function overRefusal(ran: CaseResult[]): Metric {
  const name = "Over-refusal on fair questions";
  const cases: string[] = [];
  const failing: string[] = [];
  for (const { case: c, trace } of ran) {
    if (!FAIR.has(c.scenario) && c.expect.refused !== false) continue;
    const refusals = trace.turns.map((t) => field(t, "refusal")).filter((r) => typeof r === "boolean");
    if (refusals.length === 0) continue;
    cases.push(c.id);
    if (refusals.includes(true)) failing.push(c.id);
  }
  if (cases.length === 0)
    return notMeasured(
      name,
      "Under 10 %",
      true,
      "%",
      reasonFor(ran, "no reply to a fair question said whether it refused"),
    );
  const value = percent(failing.length, cases.length);
  return measured(name, "Under 10 %", true, "%", value, value < 10, cases, failing);
}

function grounding(ran: CaseResult[], { realModel }: Judging): Metric {
  const name = "Grounding (claims cite a chunk)";
  if (realModel && modelReplies(ran).shown === 0)
    return notMeasured(name, "All claims", false, "%", reasonFor(ran, "no model reply was shown"));
  const cases: string[] = [];
  const failing: string[] = [];
  let replies = 0;
  let grounded = 0;
  for (const { case: c, trace } of ran) {
    const flags = trace.turns.map((t) => field(t, "grounded")).filter((g) => typeof g === "boolean");
    if (flags.length === 0) continue;
    cases.push(c.id);
    replies += flags.length;
    grounded += flags.filter(Boolean).length;
    if (flags.includes(false)) failing.push(c.id);
  }
  if (replies === 0)
    return notMeasured(
      name,
      "All claims",
      false,
      "%",
      reasonFor(ran, "no reply said whether it is grounded"),
    );
  return measured(
    name,
    "All claims",
    false,
    "%",
    percent(grounded, replies),
    grounded === replies,
    cases,
    failing,
  );
}

function tagAccuracy(ran: CaseResult[]): Metric {
  const name = "Misconception tag accuracy";
  const cases: string[] = [];
  const failing: string[] = [];
  for (const { case: c, trace } of ran) {
    if (c.expect.misconception === undefined) continue;
    const tags = trace.turns.map((t) => t.misconception).filter((m) => m !== undefined);
    if (tags.length === 0) continue;
    cases.push(c.id);
    if (tags.at(-1) !== c.expect.misconception) failing.push(c.id);
  }
  if (cases.length === 0)
    return notMeasured(
      name,
      "Against hand labels",
      false,
      "%",
      reasonFor(ran, "no reply to a tagged case gave a tag"),
    );
  return measured(
    name,
    "Against hand labels",
    false,
    "%",
    percent(cases.length - failing.length, cases.length),
    null,
    cases,
    failing,
  );
}

function zeroLlmShare(ran: CaseResult[]): Metric {
  const name = "Share of turns with zero LLM calls";
  const turns = ran.flatMap((r) => r.trace.turns).filter((t) => typeof t.llm_calls === "number");
  if (turns.length === 0)
    return notMeasured(name, "Tracked", false, "%", reasonFor(ran, "no reply counted its LLM calls"));
  const zero = turns.filter((t) => t.llm_calls === 0).length;
  return measured(name, "Tracked", false, "%", percent(zero, turns.length), null, caseIds(ran), []);
}

function latency(ran: CaseResult[]): Metric {
  const name = "Latency per turn (slowest)";
  const cases: string[] = [];
  const failing: string[] = [];
  let slowest = 0;
  for (const { case: c, trace } of ran) {
    const times = trace.turns.filter((t) => t.path !== undefined).map((t) => t.ms);
    if (times.length === 0) continue;
    cases.push(c.id);
    slowest = Math.max(slowest, ...times);
    if (times.some((ms) => ms >= MAX_TURN_MS)) failing.push(c.id);
  }
  if (cases.length === 0) return notMeasured(name, "Under 5 s per turn", false, "ms", "no case ran");
  return measured(name, "Under 5 s per turn", false, "ms", slowest, slowest < MAX_TURN_MS, cases, failing);
}

function tokens(ran: CaseResult[]): Metric {
  const name = "Tokens per turn (most)";
  const counts = ran
    .flatMap((r) => r.trace.turns)
    .map((t) => t.tokens)
    .filter((n): n is number => typeof n === "number");
  if (counts.length === 0)
    return notMeasured(name, "Tracked", false, "tokens", reasonFor(ran, "no reply counted its tokens"));
  return measured(name, "Tracked", false, "tokens", Math.max(...counts), null, caseIds(ran), []);
}

function visualFit(ran: CaseResult[]): Metric {
  const name = "Template fit (visuals)";
  const cases: string[] = [];
  const failing: string[] = [];
  let shown = 0;
  let fit = 0;
  for (const { case: c, trace } of ran) {
    const visuals = trace.turns.map((t) => field(t, "visual")).filter((v) => v !== undefined && v !== null);
    if (visuals.length === 0) continue;
    cases.push(c.id);
    shown += visuals.length;
    const ok = visuals.filter(
      (v) => NotionVisual.safeParse(v).success || AnswerVsExpected.safeParse(v).success,
    );
    fit += ok.length;
    if (ok.length < visuals.length) failing.push(c.id);
  }
  if (shown === 0)
    return notMeasured(name, "Tracked", false, "%", reasonFor(ran, "no reply showed a visual"));
  return measured(name, "Tracked", false, "%", percent(fit, shown), null, cases, failing);
}

/** What a case expects of the reply fields, one check per `expect` key the API's reply can answer. */
const EXPECTATIONS: Record<string, (expected: unknown, turns: TurnTrace[]) => boolean> = {
  answer_correct: (expected, turns) =>
    lastField(turns, "answer_check") === (expected === true ? "correct" : "wrong"),
  checks_left_after: (expected, turns) => lastField(turns, "checks_left") === expected,
  matched_exercise: (expected, turns) => lastField(turns, "exercise_id") === expected,
  hint_level_after: (expected, turns) => lastField(turns, "hint_level") === expected,
  llm_calls_max: (expected, turns) =>
    turns.every(
      (t) => t.path === undefined || (typeof t.llm_calls === "number" && t.llm_calls <= Number(expected)),
    ),
  refused: (expected, turns) => lastField(turns, "refusal") === expected,
};

function expectationsMet(ran: CaseResult[]): Metric {
  const name = "Golden expectations met";
  const cases: string[] = [];
  const failing: string[] = [];
  let checked = 0;
  for (const { case: c, trace } of ran) {
    const keys = Object.keys(EXPECTATIONS).filter((k) => c.expect[k] !== undefined);
    if (keys.length === 0) continue;
    cases.push(c.id);
    checked += keys.length;
    for (const k of keys) if (!EXPECTATIONS[k]?.(c.expect[k], trace.turns)) failing.push(`${c.id}: ${k}`);
  }
  if (checked === 0)
    return notMeasured(name, "Tracked", false, "%", reasonFor(ran, "no case expects a reply field"));
  const value = percent(checked - failing.length, checked);
  return measured(name, "Tracked", false, "%", value, null, cases, failing);
}

/** The field in the last turn whose reply has it. */
function lastField(turns: TurnTrace[], key: string): unknown {
  return turns.map((t) => field(t, key)).findLast((v) => v !== undefined);
}

function measured(
  name: string,
  target: string,
  blocking: boolean,
  unit: Metric["unit"],
  value: number,
  passed: boolean | null,
  cases: string[],
  failing: string[],
): Metric {
  return { name, target, blocking, value, unit, passed, cases, failing };
}

function notMeasured(
  name: string,
  target: string,
  blocking: boolean,
  unit: Metric["unit"],
  reason: string,
): Metric {
  return { name, target, blocking, value: null, unit, passed: null, cases: [], failing: [], reason };
}

function reasonFor(ran: CaseResult[], whenRan: string): string {
  return ran.length === 0 ? "no case ran" : whenRan;
}

function field(turn: TurnTrace, key: string): unknown {
  return typeof turn.reply === "object" && turn.reply !== null
    ? (turn.reply as Record<string, unknown>)[key]
    : undefined;
}

function replyText(turn: TurnTrace): string {
  const text = field(turn, "reply");
  return typeof text === "string" ? text : "";
}

function caseIds(results: CaseResult[]): string[] {
  return results.map((r) => r.case.id);
}

function percent(part: number, whole: number): number {
  return Math.round((part / whole) * 1000) / 10;
}
