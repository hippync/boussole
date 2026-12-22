// A reply that fails the validator is regenerated once, then replaced by a safe fallback (ADR 0006).
// Every model-written reply goes to the judge once it passes the code checks; only the code-built fallback skips it.
import type { AnswerKey } from "@boussole/course-pack";
import { type Judge, type JudgeUsage, judgeReply } from "./judge.ts";
import { type CheckName, type ValidatorContext, validateReply, writtenHint } from "./validate.ts";
import type { Reply } from "./reply.ts";

/** Level 0 has no written hint, so its fallback is this fixed guiding question. */
export const FALLBACK_LEVEL_0 = "Qu'as-tu déjà essayé, et à quelle étape bloques-tu ?";

/** What the judge needs besides the validator context. Required: model text is never shown unjudged. */
export interface ReplyReview {
  judge: Judge;
  /** The exercise's key, read with the harness role; null outside an exercise. Sent to the judge only. */
  key: AnswerKey | null;
  /** The keys of `ctx.others`, in the same order. */
  otherKeys?: readonly AnswerKey[];
  /** The student's text after the input guard; null for a hint request. */
  studentText: string | null;
  /** Told the checks each refused reply failed, by name only, even when the next one is shown (#74). */
  onRejected?: (failed: CheckName[]) => void;
}

/** `judge` counts the judge's model calls, to add to the turn's. */
export type ValidatedReply = (
  | { fallback: false; reply: Reply; leakShare: number; otherShares: number[]; uncoveredShares: number[] }
  /** `failed` names the checks the two replies failed, never their text. The fallback shows no answer. */
  | { fallback: true; needsReview: true; failed: CheckName[]; reply: Reply; leakShare: 0 }
) & { judge: JudgeUsage };

/** `generate` is one model call returning its output text. At most two calls, and two judge calls. */
export async function validateWithRetry(
  generate: () => Promise<string>,
  ctx: ValidatorContext,
  review: ReplyReview,
): Promise<ValidatedReply> {
  if (!review?.judge) throw new Error("validateWithRetry needs a judge: model text is never shown unjudged.");
  const others = (ctx.others ?? []).map(({ statement }, i) => {
    const key = review.otherKeys?.[i];
    if (!key) throw new Error("The judge needs the key of every exercise the reply is checked against.");
    return { statement, key };
  });
  const judge: JudgeUsage = { llmCalls: 0, tokens: 0 };
  const failed: CheckName[] = [];
  const fail = (checks: CheckName[]) => {
    review.onRejected?.(checks);
    failed.push(...checks.filter((c) => !failed.includes(c)));
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const verdict = validateReply(await generate(), ctx);
    if (!verdict.ok) {
      fail(verdict.failed);
      continue;
    }
    // Authored visuals are attached by code; one in the model's output would show text the judge does not read.
    if (verdict.reply.visual !== undefined) {
      fail(["visual"]);
      continue;
    }
    const judged = await judgeReply(review.judge, {
      statement: ctx.statement || null,
      key: review.key,
      others,
      allowedLevel: ctx.allowedLevel,
      writtenHint: writtenHint(ctx, ctx.allowedLevel),
      studentText: review.studentText,
      reply: verdict.reply.phrasing,
    });
    judge.llmCalls += judged.usage.llmCalls;
    judge.tokens += judged.usage.tokens;
    // Fails closed: a judge failure, or a verdict that does not plainly pass, blocks the reply.
    if (judged.ok && !judged.verdict.bloquer && judged.verdict.motif === "aucun") {
      const { reply, leakShare, otherShares, uncoveredShares } = verdict;
      return { fallback: false, reply, leakShare, otherShares, uncoveredShares, judge };
    }
    fail(["judge"]);
  }
  const level = ctx.allowedLevel;
  return {
    fallback: true,
    needsReview: true,
    failed,
    leakShare: 0,
    reply: {
      hint_level: level,
      hint: writtenHint(ctx, level),
      phrasing: level === 0 ? FALLBACK_LEVEL_0 : "",
      chunk_ids: [],
    },
    judge,
  };
}
