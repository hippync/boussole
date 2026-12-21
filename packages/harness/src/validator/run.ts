// A reply that fails the validator is regenerated once, then replaced by a safe fallback (ADR 0006).
import { type CheckName, type ValidatorContext, validateReply, writtenHint } from "./validate.ts";
import type { Reply } from "./reply.ts";

/** Level 0 has no written hint, so its fallback is this fixed guiding question. */
export const FALLBACK_LEVEL_0 = "Qu'as-tu déjà essayé, et à quelle étape bloques-tu ?";

export type ValidatedReply =
  | { fallback: false; reply: Reply; leakShare: number }
  /** `failed` names the checks the two replies failed, never their text. The fallback shows no answer. */
  | { fallback: true; needsReview: true; failed: CheckName[]; reply: Reply; leakShare: 0 };

/** `generate` is one model call returning its output text. At most two calls. */
export async function validateWithRetry(
  generate: () => Promise<string>,
  ctx: ValidatorContext,
): Promise<ValidatedReply> {
  const failed: CheckName[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const verdict = validateReply(await generate(), ctx);
    if (verdict.ok) return { fallback: false, reply: verdict.reply, leakShare: verdict.leakShare };
    failed.push(...verdict.failed.filter((c) => !failed.includes(c)));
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
  };
}
