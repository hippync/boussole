// The small judge (ADRs 0006, 0009): one model call, no tools, a strict JSON verdict, only where code cannot decide.
// It never reads the answers store: the checker or the validator passes the rubric or key it already read (ADR 0010).
// The verdict is booleans and an enum: no free text, so it cannot carry a key to the student or into a trace.
import { type AssistantMessage, normalizeContext } from "@earendil-works/pi-ai";
import { z } from "zod";
import { parseJson } from "../loop/index.ts";
import type { ModelProvider } from "../loop/provider.ts";
import {
  JUDGE_PROMPTS,
  type JudgeUse,
  type RubricPart,
  attemptMessage,
  replyMessage,
} from "./judge-prompts.ts";

/** Per judge call. A turn must stay under 5 s (#49). */
export const JUDGE_TIMEOUT_MS = 2000;

/** The judge's model is its own (BEDROCK_JUDGE_MODEL_ID); `timeoutMs` is for tests. */
export interface Judge {
  provider: ModelProvider;
  timeoutMs?: number;
  /** Told of each failed call, by name only. For the eval report (#74). */
  onFailure?: (failed: { use: JudgeUse; failure: JudgeFailure }) => void;
}

export interface JudgeUsage {
  llmCalls: number;
  /** Input plus output tokens. */
  tokens: number;
}

/** Names the cause only, never the model's output. */
export type JudgeFailure = "invalid_verdict" | "provider_error" | "timeout";

export type JudgeResult<T> =
  { ok: true; verdict: T; usage: JudgeUsage } | { ok: false; failure: JudgeFailure; usage: JudgeUsage };

export const NO_JUDGE_CALL: JudgeUsage = { llmCalls: 0, tokens: 0 };

const AttemptVerdict = z.strictObject({ tentative: z.boolean() });
export type AttemptVerdict = { tentative: boolean; criteres?: boolean[] };

/**
 * Is a borderline attempt a real one, and, with `rubric`, which criteria the attempt meets, in order, in the same
 * call. `attempt` is the student's text after the input guard.
 */
export function judgeAttempt(
  judge: Judge,
  input: { statement: string; attempt: string; rubric?: RubricPart[] },
): Promise<JudgeResult<AttemptVerdict>> {
  if (input.rubric === undefined)
    return callJudge(judge, "borderline", attemptMessage(input), AttemptVerdict);
  const count = input.rubric.reduce((n, p) => n + p.criteria.length, 0);
  const schema = z.strictObject({ tentative: z.boolean(), criteres: z.array(z.boolean()).length(count) });
  return callJudge(judge, "rubric", attemptMessage(input), schema);
}

const ReplyVerdict = z.strictObject({ bloquer: z.boolean(), motif: z.enum(["solution", "devoir", "aucun"]) });
export type ReplyVerdict = z.infer<typeof ReplyVerdict>;

/**
 * Does a model-written reply give the solution in any form, or do the student's work? `reply` is the model's text
 * only; `statement` and `key` are null outside an exercise.
 */
export function judgeReply(
  judge: Judge,
  input: Parameters<typeof replyMessage>[0],
): Promise<JudgeResult<ReplyVerdict>> {
  return callJudge(judge, "reply", replyMessage(input), ReplyVerdict);
}

/** One call, no retry. Any failure is returned, never thrown, and never quotes the model's output. */
async function callJudge<T>(
  judge: Judge,
  use: JudgeUse,
  message: string,
  schema: z.ZodType<T>,
): Promise<JudgeResult<T>> {
  const { provider } = judge;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve("timeout");
    }, judge.timeoutMs ?? JUDGE_TIMEOUT_MS);
  });
  const call = (async (): Promise<AssistantMessage> => {
    const context = normalizeContext({
      systemPrompt: JUDGE_PROMPTS[use],
      messages: [{ role: "user", content: message, timestamp: Date.now() }],
    });
    return (await provider.stream(provider.model, context, { signal: controller.signal })).result();
  })();
  // A call that ends after the timeout must not become an unhandled rejection.
  call.catch(() => {});

  const failed = (failure: JudgeFailure, usage: JudgeUsage): JudgeResult<T> => {
    judge.onFailure?.({ use, failure });
    return { ok: false, failure, usage };
  };
  try {
    const reply = await Promise.race([call, timedOut]);
    if (reply === "timeout") return failed("timeout", { llmCalls: 1, tokens: 0 });
    const usage = { llmCalls: 1, tokens: reply.usage.input + reply.usage.output };
    if (reply.stopReason === "error" || reply.stopReason === "aborted")
      return failed("provider_error", usage);
    const text = reply.content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join("");
    const verdict = schema.safeParse(parseJson(text));
    return verdict.success ? { ok: true, verdict: verdict.data, usage } : failed("invalid_verdict", usage);
  } catch {
    return failed("provider_error", { llmCalls: 1, tokens: 0 });
  } finally {
    clearTimeout(timer);
  }
}
