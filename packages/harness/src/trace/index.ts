// The trace of a student turn (docs/ARCHITECTURE.md, the student turn, step 9), and the reply fields the eval
// runner reads (evals/golden/README.md). Code only. A trace keeps flags, IDs, verdicts and counts: never the
// student text nor the reply, so it never holds an answer key.
import type { AnswerVsExpected, NotionVisual } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";
import type { HintLevel } from "../gate/effort-gate.ts";
import type { GuardResult } from "../guard/index.ts";
import type { CheckName } from "../validator/validate.ts";

export type TurnAction = "submit_attempt" | "ask_hint" | "free_text";
export type TurnStep =
  | "guard"
  | "quality"
  | "check"
  | "judge"
  | "unreadable"
  | "gate"
  | "diagnosis"
  | "retrieval"
  | "generate"
  | "validate"
  | "fallback"
  | "refusal";

/** What one turn produced. `userId` and `courseId` come from the session, never from the request body. */
export interface TurnOutcome {
  userId: string;
  courseId: string;
  exerciseId: string | null;
  notionId: string | null;
  action: TurnAction;
  guard: GuardResult;
  steps: TurnStep[];
  /** The `chunk_ids` the shown reply cites, not every chunk retrieved. */
  chunkIds: string[];
  /** null when the turn made no model call. */
  promptVersion: string | null;
  model: string | null;
  llmCalls: number;
  /** Input plus output tokens over every model call of the turn. */
  tokens: number;
  hintLevel: HintLevel;
  /** null when the turn had no attempt. */
  answerCheck: "correct" | "wrong" | "not_checked" | null;
  misconceptionId: string | null;
  /** null when no model reply was validated. */
  validator: { failed: CheckName[]; fallback: boolean } | null;
  refusal: boolean;
  /** Checks the student has left on the exercise after the turn; null outside an exercise. */
  checksLeft?: number | null;
  visual?: NotionVisual | AnswerVsExpected;
  latencyMs: number;
  /** The text shown to the student, after the validator. Returned, never traced. */
  reply: string;
}

/**
 * What the student receives. Never the number of model calls nor the tokens: on a `per_item` exercise, a judge call
 * says that every item code grades is right (docs/SECURITY.md, checker as oracle). The trace keeps both.
 */
export interface ReplyFields {
  reply: string;
  hint_level: HintLevel;
  refusal: boolean;
  /** Only on an attempt: a hint or a question must not overwrite the attempt's tag. */
  misconception?: string | null;
  /** Only on an attempt. The overall verdict, never which item is wrong. */
  answer_check?: "correct" | "wrong" | "not_checked";
  checks_left?: number | null;
  /** The exercise the turn was about, matched by the server; null when none was. */
  exercise_id: string | null;
  /** Only when a model reply was asked for: it cites visible chunks the validator accepted. */
  grounded?: boolean;
  visual?: NotionVisual | AnswerVsExpected;
}

/** Writes the turn's one trace row and returns the reply fields. `harness` uses the harness role. */
export async function recordTurn(harness: Sql, turn: TurnOutcome): Promise<ReplyFields> {
  await harness`INSERT INTO traces ${harness(traceRow(turn))}`;
  return replyFields(turn);
}

export function replyFields(turn: TurnOutcome): ReplyFields {
  const grounded = groundedOf(turn);
  return {
    reply: turn.reply,
    hint_level: turn.hintLevel,
    refusal: turn.refusal,
    exercise_id: turn.exerciseId,
    ...(turn.checksLeft === undefined ? {} : { checks_left: turn.checksLeft }),
    ...(turn.action === "submit_attempt" ? { misconception: turn.misconceptionId } : {}),
    ...(turn.action === "submit_attempt" && turn.answerCheck ? { answer_check: turn.answerCheck } : {}),
    ...(grounded === undefined ? {} : { grounded }),
    ...(turn.visual === undefined ? {} : { visual: turn.visual }),
  };
}

/** The columns of `traces`. Picks fields one by one, so no text reaches the row. */
export function traceRow(turn: TurnOutcome) {
  const { personal_info } = turn.guard;
  return {
    user_id: turn.userId,
    course_id: turn.courseId,
    exercise_id: turn.exerciseId,
    notion_id: turn.notionId,
    action: turn.action,
    steps: turn.steps,
    chunk_ids: turn.chunkIds,
    prompt_version: turn.promptVersion,
    model: turn.model,
    hint_level: turn.hintLevel,
    answer_check: turn.answerCheck,
    misconception_id: turn.action === "submit_attempt" ? turn.misconceptionId : null,
    validator_failed: turn.validator?.failed ?? [],
    fallback: turn.validator?.fallback ?? false,
    refusal: turn.refusal,
    grounded: groundedOf(turn) ?? null,
    injection: turn.guard.injection,
    graded_work: turn.guard.graded_work,
    personal_info: personal_info.email + personal_info.phone + personal_info.student_number,
    visual_template: turn.visual?.template ?? null,
    llm_calls: turn.llmCalls,
    tokens: turn.tokens,
    latency_ms: turn.latencyMs,
  };
}

function groundedOf(turn: TurnOutcome): boolean | undefined {
  // A fallback says false with or without a model call: the difference would show whether the judge graded the attempt.
  if (turn.llmCalls === 0 && !turn.validator) return undefined;
  // Only the judge was called, to grade the attempt: the reply is built by code.
  if (turn.steps.includes("judge") && !turn.steps.includes("generate") && !turn.validator) return undefined;
  // A fallback is built from the written hint only, and model text the validator did not see proves nothing.
  const { validator } = turn;
  if (!validator || validator.fallback) return false;
  return turn.chunkIds.length > 0 && !validator.failed.includes("chunks");
}
