// One student turn (docs/ARCHITECTURE.md, the student turn): guard, attempt quality, answer check, effort gate,
// diagnosis, reply, validator, trace. The only path from a route to the harness; the order is fixed here (ADR 0002).
import type { TutorError, TutorReply } from "@boussole/api-types";
import type { AnswerVsExpected } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";
import { checkAttemptQuality } from "../checks/attempt-quality.ts";
import { answerVsExpectedFor, checkExerciseAttempt, type ExerciseCheck } from "../checks/check-exercise.ts";
import { diagnose } from "../diagnosis/index.ts";
import {
  type Attempt,
  DEFAULT_HINT_CEILING,
  DEFAULT_MIN_HINT_DELAY_MS,
  type HintLevel,
} from "../gate/effort-gate.ts";
import { type HintLadder, readLadder } from "../gate/ladder.ts";
import { gateTurn, type HintKey } from "../gate/store.ts";
import { guardInput } from "../guard/index.ts";
import { replyGenerator } from "../loop/index.ts";
import { PROMPT_VERSION, type PromptKind } from "../loop/prompts.ts";
import type { ModelProvider } from "../loop/provider.ts";
import { type EmbedQuery, visibleChunkIds } from "../loop/tools.ts";
import { recordTurn, replyFields, type TurnAction, type TurnOutcome, type TurnStep } from "../trace/index.ts";
import { type HiddenContent, hiddenContentFor } from "../validator/context.ts";
import { loadProbes } from "../validator/leak.ts";
import { JUDGE_PROMPT_VERSION } from "../validator/judge-prompts.ts";
import type { JudgeUse } from "../validator/judge-prompts.ts";
import type { Judge, JudgeFailure } from "../validator/judge.ts";
import { addLeakScore, leakScoresOf } from "../validator/leak-score.ts";
import { FALLBACK_LEVEL_0, validateWithRetry } from "../validator/run.ts";
import { type CheckName, DEFAULT_LEAK_THRESHOLD, writtenHint } from "../validator/validate.ts";
import { limitsFor } from "./limits.ts";
import { matchByCode, mentionedByCode, nearestExercise, visibleTexts } from "./match.ts";
import { type TimedCall, turnMeter } from "./meter.ts";
import { REPLIES } from "./replies.ts";

/** Under 5 s per turn (docs/EVALS.md): the rest is for the database and the network. */
export const TURN_BUDGET_MS = 4500;
/** With less than this left, a model reply is not started: it would be paid for and thrown away. */
export const MIN_REPLY_MS = 1000;
/** Exercises one reply can be checked against, in one judge call. Above, the student gets the written fallback. */
export const MAX_CHECKED_EXERCISES = 5;

/** No default for the model, the judge or the embedder: a caller that forgets one does not compile. */
export interface TutorDeps {
  /** Harness role. */
  harness: Sql;
  /** App role: everything the model's tools read. */
  app: Sql;
  provider: ModelProvider;
  judge: Judge;
  embed: EmbedQuery;
  /** The prof's list of graded work; empty for the pilot (docs/PRODUCT.md). */
  gradedWork?: readonly string[];
  budgetMs?: number;
  now?: () => Date;
  /** Told what failed (model reply, comparison, observer, trace): never the student's text nor the reply. */
  log?: (message: string) => void;
  /** Told once per turn why a model reply was not shown. The eval run sets it; the API never does (#74). */
  observe?: (facts: TurnFacts) => void;
}

/**
 * Why a turn went as it did: names and numbers, never a text. Not in the trace nor in the reply fields: the judge's
 * calls and failures say something about the answer (docs/SECURITY.md, checker as oracle).
 */
export interface TurnFacts {
  /** The checks each refused model reply failed, in order. */
  rejected: CheckName[][];
  judgeFailures: { use: JudgeUse; failure: JudgeFailure }[];
  /** Why an attempt was not checked. */
  notChecked: Extract<ExerciseCheck, { check: "not_checked" }>["reason"] | null;
  budgetSpent: boolean;
  /** Why the model was not asked for a reply the turn needed. */
  notAsked:
    | "too_little_time"
    | "no_exercise_found"
    | "too_many_exercises"
    | `${Exclude<FailedStep, "model">}_failed`
    | null;
  /** What failed once the model was asked, when no check and no time limit stopped the reply. */
  replyFailed: FailedStep | null;
  calls: TimedCall[];
}

/** The kind of step an exception came from, never its text. */
type FailedStep = "model" | "embedding" | "database" | "other";

/** `userId` and `courseId` come from the session; `exerciseId` from the URL, null outside an exercise. */
export interface TurnRequest {
  userId: string;
  courseId: string;
  action: TurnAction;
  exerciseId: string | null;
  text: string;
}

export type TurnResult =
  | { ok: true; reply: TutorReply }
  | { ok: false; error: Extract<TutorError, "unknown_exercise" | "turn_in_progress"> };

export interface Tutor {
  turn(request: TurnRequest): Promise<TurnResult>;
  /** What the student already unlocked on an exercise of the course. Changes nothing, calls no model. */
  ladder(key: HintKey): Promise<HintLadder>;
}

export function createTutor(deps: TutorDeps): Tutor {
  // One turn at a time per student: parallel requests cannot outrun the hourly limits. Per process, so several API
  // processes could each let one turn pass; what must never break (checks, leak score) is settled in the database.
  const running = new Set<string>();
  return {
    async turn(request) {
      if (running.has(request.userId)) return { ok: false, error: "turn_in_progress" };
      running.add(request.userId);
      try {
        return await runTurn(deps, request);
      } finally {
        running.delete(request.userId);
      }
    },
    ladder: (key) => readLadder(deps.harness, key),
  };
}

interface ExerciseContext {
  id: string;
  notionId: string;
  maxChecks: number;
  statement: string;
  hidden: HiddenContent;
}

/** What the turn says, before the trace. */
interface Said {
  reply: string;
  refusal?: boolean;
  chunkIds?: string[];
  validator?: { failed: CheckName[]; fallback: boolean };
}

async function runTurn(deps: TutorDeps, request: TurnRequest): Promise<TurnResult> {
  const { harness, app } = deps;
  const { userId, courseId, action } = request;
  const started = performance.now();
  // Postgres refuses a null character in a text: no exercise has one.
  if (request.exerciseId?.includes("\0")) return { ok: false, error: "unknown_exercise" };
  const known = await app`
    SELECT 1 FROM exercises WHERE course_id = ${courseId} AND id = ${request.exerciseId}`;
  if (request.exerciseId !== null && known.length === 0) return { ok: false, error: "unknown_exercise" };

  const meter = turnMeter(deps.budgetMs ?? TURN_BUDGET_MS);
  try {
    const steps: TurnStep[] = ["guard"];
    const guard = guardInput(request.text, deps.gradedWork ?? []);
    const { text } = guard;
    const { statements, corpus } = await visibleTexts(app, courseId);
    // An attempt is graded with the key of the exercise it was sent to, whatever it says.
    const exerciseId =
      action === "submit_attempt"
        ? request.exerciseId
        : matchByCode(text, request.exerciseId, statements, corpus);
    const exercise =
      exerciseId === null ? null : await exerciseContext(deps, courseId, exerciseId, statements);
    const limits = await limitsFor(harness, { userId, courseId, exerciseId });
    const facts: Pick<TurnFacts, "rejected" | "judgeFailures" | "notAsked" | "replyFailed"> = {
      rejected: [],
      judgeFailures: [],
      notAsked: null,
      replyFailed: null,
    };
    let embedFailure: unknown;
    const embed = meter.embed(async (query) => {
      try {
        return await deps.embed(query);
      } catch (e) {
        embedFailure = e;
        throw e;
      }
    });
    const judge: Judge = {
      ...deps.judge,
      provider: meter.wrap(deps.judge.provider, JUDGE_PROMPT_VERSION),
      // A call the budget cut is told as such, not as a failure of the judge.
      onFailure: (failed) => void (meter.spent() || facts.judgeFailures.push(failed)),
    };
    const onRejected = (failed: CheckName[]) => void (meter.spent() || facts.rejected.push(failed));

    // Attempt quality and answer check. Text the guard flagged is never an attempt.
    let checked: ExerciseCheck | null = null;
    if (exercise && action === "submit_attempt" && guard.counts_as_attempt) {
      steps.push("quality", "check");
      let quality = checkAttemptQuality(text, exercise.statement);
      if (quality.outcome === "borderline" && !limits.attemptJudge)
        quality = { outcome: "not_real", reason: "judge" };
      checked = await checkExerciseAttempt(
        harness,
        { courseId, exerciseId: exercise.id, userId },
        text,
        quality,
        {
          judge: limits.attemptJudge ? judge : { ...judge, provider: closed(judge.provider) },
          statement: exercise.statement,
        },
      );
      if (meter.totals().llmCalls > 0) steps.push("judge");
    }

    // Effort gate, on the quality the judge resolved. No lock is held outside this call.
    let level: HintLevel = 0;
    let leakScore = 0;
    let checksLeft: number | null = null;
    let answerCheck: TurnOutcome["answerCheck"] = action === "submit_attempt" ? "not_checked" : null;
    let attempts = 0;
    if (exercise) {
      steps.push("gate");
      // An unreadable order is not an attempt for the gate: nothing is counted (#73).
      const unreadable = checked?.check === "not_checked" && checked.reason === "unreadable";
      const attempt: Attempt | null =
        checked && !unreadable ? { quality: checked.quality, check: checked.check } : null;
      const gate = await gateTurn(
        harness,
        { userId, courseId, exerciseId: exercise.id },
        {
          attempt,
          visuals: [],
          now: deps.now?.() ?? new Date(),
          settings: {
            hint_ceiling: DEFAULT_HINT_CEILING,
            min_hint_delay_ms: DEFAULT_MIN_HINT_DELAY_MS,
            max_checks: exercise.maxChecks,
          },
        },
      );
      level = gate.allowed_hint_level;
      leakScore = gate.leakScore;
      attempts = gate.state.attempts;
      checksLeft = Math.max(0, exercise.maxChecks - gate.state.checks_used);
      // Another turn used the last check in between: this verdict was not paid for, so nobody sees it.
      if (checked && checked.check !== "not_checked" && !gate.checkCounted)
        checked = { ...checked, check: "not_checked", reason: "no_checks_left" };
      if (checked) answerCheck = checked.check;
    }
    const hint = exercise ? writtenHint(exercise.hidden, level) : "";
    /** The written hint alone, or the fixed guiding question at level 0. */
    const safe = hint || FALLBACK_LEVEL_0;

    const generate = async (kind: PromptKind, lead: string): Promise<Said> => {
      const fallback = (failed: CheckName[]): Said => {
        steps.push("fallback");
        return { reply: paragraphs(lead, safe), validator: { failed, fallback: true } };
      };
      const notAsked = (reason: TurnFacts["notAsked"]): Said => {
        if (!meter.spent()) facts.notAsked = reason;
        return fallback([]);
      };
      const enough = () => meter.remainingMs() >= MIN_REPLY_MS;
      if (!enough()) return notAsked("too_little_time");
      try {
        // The judge and the hint rules cover the exercises the text may be about. That is a guess, so the rules on key
        // values and the leak score also cover the rest of the course (uncovered below). The turn's own exercise
        // comes first; without one, the nearest does, at level 0.
        const nearest = await meter.within(nearestExercise(app, courseId, embed, text));
        if (!nearest) return notAsked("no_exercise_found");
        const ids = new Set([
          exercise?.id ?? nearest,
          ...(request.exerciseId === null ? [] : [request.exerciseId]),
          ...mentionedByCode(text, statements, corpus),
          nearest,
        ]);
        if (ids.size > MAX_CHECKED_EXERCISES) return notAsked("too_many_exercises");
        const scores = await leakScoresOf(harness, userId, courseId);
        const checkedAgainst = await Promise.all(
          [...ids].map(async (id) => ({
            ...(id === exercise?.id ? exercise : await exerciseContext(deps, courseId, id, statements)),
            leakScore: id === exercise?.id ? leakScore : (scores.get(id) ?? 0),
          })),
        );
        const [guarding, ...others] = checkedAgainst;
        if (!guarding || !enough()) return notAsked("too_little_time");
        const scope = { courseId, notionId: guarding.notionId };
        const generator = replyGenerator(
          {
            kind,
            allowedLevel: level,
            writtenHint: hint,
            statement: exercise?.statement ?? "aucun",
            summary: {
              attempts,
              hintLevel: level,
              misconceptionsSeen: exercise ? await misconceptionsSeen(harness, request, exercise.id) : [],
            },
            attempt: text,
          },
          meter.wrap(deps.provider, PROMPT_VERSION),
          {
            app,
            scope,
            embed: (query) => {
              if (!steps.includes("retrieval")) steps.push("retrieval");
              return embed(query);
            },
          },
        );
        const [visible, courseProbes] = await Promise.all([
          visibleChunkIds(app, scope),
          loadProbes(harness, courseId),
        ]);
        const uncovered = [...courseProbes]
          .filter(([id]) => !ids.has(id))
          .map(([id, probes]) => ({ id, probes, leakScore: scores.get(id) ?? 0 }));
        steps.push("generate", "validate");
        const result = await meter.within(
          validateWithRetry(
            generator.generate,
            {
              allowedLevel: level,
              writtenHints: guarding.hidden.writtenHints,
              visibleChunkIds: visible,
              statement: guarding.statement,
              probes: guarding.hidden.probes,
              leakScore: guarding.leakScore,
              leakThreshold: DEFAULT_LEAK_THRESHOLD,
              others: others.map((o) => ({ ...o, ...o.hidden })),
              uncovered,
            },
            {
              judge,
              key: guarding.hidden.key,
              otherKeys: others.map((o) => o.hidden.key),
              studentText: text,
              onRejected,
            },
          ),
        );
        if (!result || result.fallback) return fallback(result?.failed ?? []);
        // The scores are added before the reply is shown. If another turn raised one meanwhile, this one is not shown.
        const scored = [...checkedAgainst, ...uncovered];
        const shares = [result.leakShare, ...result.otherShares, ...result.uncoveredShares];
        for (const [i, share] of shares.entries()) {
          const id = scored[i]?.id;
          if (id === undefined || share === 0) continue;
          if ((await addLeakScore(harness, userId, courseId, id, share)) > DEFAULT_LEAK_THRESHOLD) {
            onRejected(["leak_score"]);
            return fallback(["leak_score"]);
          }
        }
        const { phrasing, chunk_ids } = result.reply;
        // A question gets its answer; the hint was already served by its own turn.
        const reply = kind === "question" ? phrasing : paragraphs(phrasing, hint);
        return { reply, chunkIds: chunk_ids, validator: { failed: [], fallback: false } };
      } catch (e) {
        (deps.log ?? console.error)(`Model reply failed: ${e instanceof Error ? e.message : String(e)}`);
        // An embedding that fails in search_notes is told to the model instead, and shows in the calls.
        const step =
          e === embedFailure
            ? "embedding"
            : typeof (e as { code?: unknown } | null)?.code === "string"
              ? "database"
              : "other";
        if (!steps.includes("generate")) return notAsked(`${step}_failed`);
        facts.replyFailed = step === "other" && meter.calls().at(-1)?.end === "error" ? "model" : step;
        return fallback([]);
      }
    };

    let misconceptionId: string | null = null;
    let visual: AnswerVsExpected | null = null;
    const say = async (): Promise<Said> => {
      if (guard.graded_work !== null || guard.injection.length > 0) {
        steps.push("refusal");
        return { reply: guard.graded_work ? REPLIES.gradedWork : REPLIES.injection, refusal: true };
      }
      if (action === "ask_hint") {
        const lead = text.trim() === "" ? REPLIES.beforeHint : REPLIES.beforeHintWithText;
        return { reply: hint ? paragraphs(lead, hint) : safe };
      }
      if (action === "free_text") {
        if (limits.model) return generate("question", "");
        steps.push("refusal");
        return { reply: paragraphs(REPLIES.limit, safe), refusal: true };
      }
      if (!checked || !exercise) throw new Error("An attempt needs an exercise");
      if (checked.check === "not_checked") {
        if (checked.reason === "not_real") return { reply: REPLIES.notReal };
        if (checked.reason === "unreadable") {
          steps.push("unreadable");
          return { reply: REPLIES.unreadableOrder };
        }
        if (checked.reason === "judge_failed") return { reply: paragraphs(REPLIES.judgeFailed, hint) };
        steps.push("refusal");
        return { reply: paragraphs(REPLIES.noChecksLeft, hint), refusal: true };
      }
      if (checked.check === "correct") return { reply: REPLIES.correct };
      steps.push("diagnosis");
      // Per-item outcomes reach the student only here, from hint level 2 (docs/SECURITY.md, checker as oracle).
      try {
        visual = await answerVsExpectedFor(harness, { courseId, exerciseId: exercise.id }, text, level);
      } catch (e) {
        // The gate has settled: the check is counted, so the turn goes on. The error text may quote the attempt.
        steps.push("comparison_failed");
        const { code, name } = e as { code?: unknown; name?: unknown };
        (deps.log ?? console.error)(
          `Comparison not built: ${typeof code === "string" ? code : String(name)}`,
        );
      }
      const diagnosis = await diagnose(harness, courseId, exercise.id, text);
      if (diagnosis.kind === "known") {
        misconceptionId = diagnosis.misconceptionId;
        return { reply: paragraphs(diagnosis.feedback, hint) };
      }
      return limits.model ? generate("diagnosis", REPLIES.wrong) : { reply: paragraphs(REPLIES.wrong, safe) };
    };
    const said = await say();
    try {
      deps.observe?.({
        ...facts,
        notChecked: checked?.check === "not_checked" ? checked.reason : null,
        budgetSpent: meter.spent(),
        calls: meter.calls(),
      });
    } catch {
      // The gate has settled: an observer must not cost the student the reply.
      (deps.log ?? console.error)("Turn facts not observed");
    }

    const outcome: TurnOutcome = {
      userId,
      courseId,
      exerciseId: exercise?.id ?? null,
      notionId: exercise?.notionId ?? null,
      action,
      guard,
      steps,
      chunkIds: said.chunkIds ?? [],
      ...meter.totals(),
      hintLevel: level,
      answerCheck,
      misconceptionId,
      validator: said.validator ?? null,
      refusal: said.refusal ?? false,
      checksLeft,
      ...(visual === null ? {} : { visual }),
      latencyMs: Math.round(performance.now() - started),
      reply: said.reply,
    };
    try {
      return { ok: true, reply: await recordTurn(harness, outcome) };
    } catch (e) {
      // The gate has settled: a check is counted, so its verdict is still given. The error text may quote the row.
      const code = (e as { code?: unknown }).code;
      (deps.log ?? console.error)(`Trace not written: ${typeof code === "string" ? code : "no code"}`);
      return { ok: true, reply: replyFields(outcome) };
    }
  } finally {
    meter.stop();
  }
}

async function exerciseContext(
  { app, harness }: TutorDeps,
  courseId: string,
  exerciseId: string,
  statements: ReadonlyMap<string, string>,
): Promise<ExerciseContext> {
  const [row] = await app<{ notion_id: string; max_checks: number }[]>`
    SELECT notion_id, max_checks FROM exercises WHERE course_id = ${courseId} AND id = ${exerciseId}`;
  const statement = statements.get(exerciseId);
  if (!row || statement === undefined)
    throw new Error(`Exercise ${exerciseId} has no statement in this course`);
  return {
    id: exerciseId,
    notionId: row.notion_id,
    maxChecks: row.max_checks,
    statement,
    hidden: await hiddenContentFor(harness, courseId, exerciseId, statement),
  };
}

async function misconceptionsSeen(
  harness: Sql,
  { userId, courseId }: TurnRequest,
  exerciseId: string,
): Promise<string[]> {
  const rows = await harness<{ id: string }[]>`
    SELECT DISTINCT misconception_id AS id FROM traces
    WHERE course_id = ${courseId} AND user_id = ${userId} AND exercise_id = ${exerciseId}
      AND misconception_id IS NOT NULL ORDER BY id`;
  return rows.map((r) => r.id);
}

/** A provider that refuses every call: the student reached a limit. The answer check then fails closed. */
function closed(provider: ModelProvider): ModelProvider {
  return { ...provider, stream: () => Promise.reject(new Error("Model call limit reached")) };
}

function paragraphs(...parts: string[]): string {
  return parts.filter(Boolean).join("\n\n");
}
