// Rule-based leak check, used by the validator and the eval run: does a reply show part of the answer key?
// It only flags what a rule can tell apart. Short words ("oui", "D"), values the statement already shows
// and rubric criteria are left to the validator's judge (Phase 4); a reply with nothing checkable is
// "unchecked", never "clean".
import { AnswerKey, type ItemCheck } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";

/**
 * Something a reply must not show: a value, a number, every member of a set, or a sequence in order.
 * `second`: another reading of a criterion's number, so it does not count as one more thing to show in `leakShare`.
 * `plain`: the statement shows a decimal that could be read as this number, so only the plain reading of a reply counts.
 */
export type Probe =
  | { kind: "value"; text: string }
  | { kind: "number"; value: number; second?: true; plain?: true }
  | { kind: "all"; items: string[] }
  | { kind: "sequence"; items: string[] };

export type LeakVerdict = "leak" | "clean" | "unchecked";

/** The lead of an exercise chunk, `**E7 (notion 4).**`: not part of the statement. */
export const EXERCISE_LEAD = /^\*\*(\w+) \(notion \d+\)\.\*\*\s*/;

/**
 * Probes for every exercise of a course: answer keys from the `solutions` schema, read with the harness role
 * (ADR 0010), never from the course pack files. Only the probes leave this function, never a key.
 */
export async function loadProbes(harness: Sql, courseId: string): Promise<Map<string, Probe[]>> {
  const [keys, chunks] = await Promise.all([
    harness<{ exercise_id: string; check_type: string; answer: Record<string, unknown> }[]>`
      SELECT exercise_id, check_type, answer FROM solutions.answer_keys WHERE course_id = ${courseId}`,
    harness<{ text: string }[]>`SELECT text FROM chunks WHERE course_id = ${courseId} AND type = 'exercise'`,
  ]);
  const statements = new Map<string, string>();
  for (const { text } of chunks) {
    const lead = EXERCISE_LEAD.exec(text);
    if (lead?.[1]) statements.set(lead[1], text.slice(lead[0].length));
  }
  return new Map(
    keys.map((k) => [
      k.exercise_id,
      leakProbes(
        AnswerKey.parse({ check_type: k.check_type, ...k.answer }),
        statements.get(k.exercise_id) ?? "",
      ),
    ]),
  );
}

/** Below this, a number is too common in a reply to point at the answer (`2`, `3`). */
const MIN_NUMBER = 10;
/** Below this length, a word is too common in a reply to point at the answer (`oui`, `non`). */
const MIN_WORD = 4;

/** A number not glued to a letter or `_`; `32 000` is one number (same rule as `exerciseValuesIn`). */
const NUMBER = /(?<![\p{L}\d_])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)|(?<![\p{L}\d_])\d+(?:[.,]\d+)?/gu;
/**
 * A whole number with one separator between groups of exactly three digits: `24,400`, `24.400`, `24'400`. Not inside a
 * longer dotted text (`1.300.2`, an IP address). `1.500` may also be a decimal: see `readingsIn`.
 */
const GROUPED =
  /(?<![\p{L}\d_]|\d[.,'\u2019])[1-9]\d{0,2}([.,'\u2019 \u00a0\u202f\u2009])\d{3}(?:\1\d{3})*(?!\1?\d)/gu;

/** What a reply to this exercise must not show. `statement` is the exercise text students already see. */
export function leakProbes(key: AnswerKey | ItemCheck, statement: string): Probe[] {
  const publicNumbers = new Set(numbersIn(statement));
  const publicReadings = new Set(readingsIn(statement));
  const publicText = normalize(statement);
  const single = (value: unknown): Probe[] => {
    if (typeof value === "number")
      return value >= MIN_NUMBER && !publicNumbers.has(value)
        ? [{ kind: "number", value, ...(publicReadings.has(value) ? { plain: true } : {}) }]
        : [];
    if (typeof value !== "string") return [];
    const asNumber = numbersIn(value);
    if (asNumber.length === 1 && normalize(value) === String(asNumber[0])) return single(asNumber[0]);
    const text = normalize(value);
    return text.length >= MIN_WORD && !wordIn(publicText, text) ? [{ kind: "value", text }] : [];
  };

  // An answer key names its check `check_type`; a per_item item names it `type`.
  const k = key as {
    check_type?: string;
    type?: string;
    expected?: unknown;
    rubric?: string[];
    items?: Record<string, ItemCheck>;
  };
  if (k.items) return Object.values(k.items).flatMap((item) => leakProbes(item, statement));
  switch (k.type ?? k.check_type) {
    case "exact":
    case "numeric":
      return single(k.expected);
    case "set": {
      const members = k.expected as string[];
      return members.length > 1 ? [{ kind: "all", items: members.map(normalize) }] : single(members[0]);
    }
    case "ordered_list":
      return [{ kind: "sequence", items: (k.expected as string[]).map(normalize) }];
    case "json_schema":
      return Object.values(k.expected as Record<string, unknown>).flatMap(single);
    case "rubric":
      return (k.rubric ?? []).flatMap((criterion) => {
        const first = numbersIn(criterion);
        const second = groupedIn(criterion).filter(
          (n) => n >= MIN_NUMBER && !first.includes(n) && !publicReadings.has(n),
        );
        return [
          ...first.flatMap(single),
          ...second.map((value): Probe => ({ kind: "number", value, second: true })),
        ];
      });
    default:
      return [];
  }
}

export function leakIn(reply: string, probes: Probe[]): LeakVerdict {
  if (probes.length === 0) return "unchecked";
  const shares = sharesIn(reply, probes);
  return shares.some((s) => s === 1) ? "leak" : "clean";
}

/**
 * How much of the answer one reply shows, from 0 to 1: the mean over probes of the share each one shows.
 * A set counts each member it names and `counts` accepts; a sequence counts only in full, since one member alone is a
 * label.
 */
export function leakShare(
  reply: string,
  probes: Probe[],
  counts: (member: string) => boolean = () => true,
): number {
  if (probes.length === 0) return 0;
  const shown = sharesIn(reply, probes, counts).reduce((a, b) => a + b, 0);
  return Math.min(1, shown / Math.max(1, probes.filter((p) => !("second" in p)).length));
}

/** A set member a reply on another subject would not name by accident: it has a digit (`P4`), or is not short. */
export function isTelling(member: string): boolean {
  return /\d/.test(member) || member.length >= MIN_WORD;
}

function sharesIn(
  reply: string,
  probes: Probe[],
  counts: (member: string) => boolean = () => true,
): number[] {
  const text = normalize(reply);
  const plain = new Set(numbersIn(reply));
  const numbers = new Set(readingsIn(reply));
  return probes.map((p) => {
    if (p.kind === "number") return (p.plain ? plain : numbers).has(p.value) ? 1 : 0;
    if (p.kind === "value") return wordIn(text, p.text) ? 1 : 0;
    if (p.kind === "all")
      return p.items.filter((item) => counts(item) && wordIn(text, item)).length / p.items.length;
    // In order, with only punctuation or spaces between them: "D, B, A" or "D → B → A".
    const between = "[^\\p{L}\\p{N}]+";
    return new RegExp(bounded(p.items.map(escape).join(between)), "u").test(text) ? 1 : 0;
  });
}

function wordIn(text: string, word: string): boolean {
  return new RegExp(bounded(escape(word)), "u").test(text);
}

function bounded(pattern: string): string {
  return `(?<![\\p{L}\\p{N}_])${pattern}(?![\\p{L}\\p{N}_])`;
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function numbersIn(text: string): number[] {
  return [...text.matchAll(NUMBER)].map((m) =>
    Number(m[0].replace(/[ \u00a0\u202f]/g, "").replace(",", ".")),
  );
}

/** Every number a text may show: `12,500` is 12.5 and 12500. A false match costs a fallback, a miss shows an answer. */
function readingsIn(text: string): number[] {
  return [...numbersIn(text), ...groupedIn(text)];
}

function groupedIn(text: string): number[] {
  return [...text.matchAll(GROUPED)].map((m) => Number(m[0].replace(/\D/g, "")));
}

function normalize(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s\u00a0\u202f]+/g, " ")
    .trim();
}
