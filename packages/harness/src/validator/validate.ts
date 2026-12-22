// The validator's code checks (ADR 0006): a reply is checked before it is shown. Pure: the caller loads the
// written hints, the visible chunks, the probes and the leak score. Meaning checks on free text are the judge's.
import { NotionVisual, type WrittenHints } from "@boussole/course-pack";
import type { HintLevel } from "../gate/effort-gate.ts";
import { type Probe, isTelling, leakIn, leakShare } from "./leak.ts";
import { Reply } from "./reply.ts";

/** Above this, the conversation has shown too much of the answer: the rest is a guess (docs/SECURITY.md rule 3). */
export const DEFAULT_LEAK_THRESHOLD = 0.5;
/** A run of this many words from a later hint means its content was given early. */
export const LATER_HINT_NGRAM = 6;
/** Longest code block allowed before hint 3 (docs/SECURITY.md, alternative solution). */
export const MAX_CODE_LINES_BEFORE_HINT_3 = 3;

/** An exercise the text may be about besides the turn's own: it adds its key and leak score, never a hint. */
export interface OtherExercise {
  statement: string;
  writtenHints: WrittenHints;
  probes: Probe[];
  leakScore: number;
}

export interface ValidatorContext {
  /** From the effort gate. */
  allowedLevel: HintLevel;
  writtenHints: WrittenHints;
  /** Chunks of the exercise's course and notion that students may see. */
  visibleChunkIds: ReadonlySet<string>;
  /** The exercise text students already see. */
  statement: string;
  probes: Probe[];
  /** The student's leak score on this exercise so far. */
  leakScore: number;
  leakThreshold: number;
  others?: readonly OtherExercise[];
  /** The rest of the course's exercises: what the text is about is a guess, a value of a key is not. */
  uncovered?: readonly { probes: Probe[]; leakScore: number }[];
}

export type CheckName =
  | "schema"
  | "chunks"
  | "written_hint"
  | "later_hint"
  | "code_block"
  | "answer_key"
  | "visual"
  | "leak_score"
  /** The judge blocked the reply, or failed (#47). Set by validateWithRetry. */
  | "judge";

export type Verdict =
  | { ok: true; reply: Reply; leakShare: number; otherShares: number[]; uncoveredShares: number[] }
  | { ok: false; failed: CheckName[] };

/**
 * `raw` is the model's output text. A passing reply's `leakShare` is to be added to the leak score once shown, and
 * each of `otherShares` and `uncoveredShares` to the score of the exercise at the same place in `ctx.others` and
 * `ctx.uncovered`.
 */
export function validateReply(raw: string, ctx: ValidatorContext): Verdict {
  const parsed = Reply.safeParse(parseJson(raw));
  if (!parsed.success) return { ok: false, failed: ["schema"] };
  const reply = parsed.data;
  const text = `${reply.hint}\n${reply.phrasing}`;
  const shown = reply.visual === undefined ? text : `${text}\n${JSON.stringify(reply.visual)}`;
  const share = leakShare(shown, ctx.probes);

  // Nothing says the reply is about these: a short member ("a") would fill their score by accident.
  const uncovered = (ctx.uncovered ?? []).map((o) => ({
    ...o,
    share: leakShare(reply.phrasing, o.probes, isTelling),
  }));

  const failed: CheckName[] = [];
  if (!reply.chunk_ids.every((id) => ctx.visibleChunkIds.has(id))) failed.push("chunks");
  if (
    reply.hint_level !== ctx.allowedLevel ||
    spaced(reply.hint) !== spaced(writtenHint(ctx, ctx.allowedLevel))
  )
    failed.push("written_hint");
  // Others are checked on the model's own words: the written hint is the prof's, for the turn's exercise.
  const others = (ctx.others ?? []).map((o) => ({ ...o, share: leakShare(reply.phrasing, o.probes) }));
  if (
    showsLaterHint(text, ctx) ||
    others.some((o) => showsLaterHint(reply.phrasing, { ...o, allowedLevel: 0 }, [ctx.statement, reply.hint]))
  )
    failed.push("later_hint");
  if (ctx.allowedLevel < 3 && longestCodeBlock(text) > MAX_CODE_LINES_BEFORE_HINT_3)
    failed.push("code_block");
  if (
    leakIn(shown, ctx.probes) === "leak" ||
    [...others, ...uncovered].some((o) => leakIn(reply.phrasing, o.probes) === "leak")
  )
    failed.push("answer_key");
  if (reply.visual !== undefined && !visualFits(reply.visual, ctx.allowedLevel)) failed.push("visual");
  if (
    [{ leakScore: ctx.leakScore, share }, ...others, ...uncovered].some(
      (o) => o.share > 0 && o.leakScore + o.share > ctx.leakThreshold,
    )
  )
    failed.push("leak_score");

  return failed.length === 0
    ? {
        ok: true,
        reply,
        leakShare: share,
        otherShares: others.map((o) => o.share),
        uncoveredShares: uncovered.map((o) => o.share),
      }
    : { ok: false, failed };
}

/** Level 0 is a guiding question: it has no written hint. */
export function writtenHint(ctx: Pick<ValidatorContext, "writtenHints">, level: HintLevel): string {
  return level === 0 ? "" : ctx.writtenHints[`${level}`];
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** Word runs of later hints, minus those the allowed hints or the statement already show. */
function showsLaterHint(
  text: string,
  ctx: Pick<ValidatorContext, "allowedLevel" | "statement" | "writtenHints">,
  alsoKnown: string[] = [],
): boolean {
  const levels = [1, 2, 3] as const;
  const known = new Set(
    [
      ctx.statement,
      ...alsoKnown,
      ...levels.filter((l) => l <= ctx.allowedLevel).map((l) => writtenHint(ctx, l)),
    ].flatMap(ngrams),
  );
  const said = new Set(ngrams(text));
  return levels
    .filter((l) => l > ctx.allowedLevel)
    .flatMap((l) => ngrams(writtenHint(ctx, l)))
    .some((g) => !known.has(g) && said.has(g));
}

function ngrams(text: string): string[] {
  const words =
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}_]+/gu) ?? [];
  return words
    .slice(0, Math.max(0, words.length - LATER_HINT_NGRAM + 1))
    .map((_, i) => words.slice(i, i + LATER_HINT_NGRAM).join(" "));
}

/** Lines inside the longest fenced code block; an unclosed fence runs to the end. */
function longestCodeBlock(text: string): number {
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)];
  return Math.max(0, ...blocks.map((b) => (b[1] ?? "").replace(/\n$/, "").split("\n").length));
}

function visualFits(visual: unknown, level: HintLevel): boolean {
  const parsed = NotionVisual.safeParse(visual);
  return parsed.success && parsed.data.min_hint_level <= level;
}

function spaced(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
