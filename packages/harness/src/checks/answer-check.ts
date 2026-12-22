import { isDeepStrictEqual } from "node:util";
import type { AnswerKey, ItemCheck } from "@boussole/course-pack";

/** The answer checker (ADR 0009): grades an attempt by its check type. Pure: no model call, no database call. */

/** `needs_judge`: a rubric the attempt answers, left to the judge (#47, `checkExerciseAttempt`). */
export type CheckOutcome = "correct" | "wrong" | "needs_judge";
export interface ItemResult {
  id: string;
  outcome: CheckOutcome;
}

/**
 * Right or wrong, never the key. Per-item outcomes are for the effort gate, diagnosis and "answer vs
 * expected": no route shows them to the student before hint level 2 (docs/SECURITY.md: checker as oracle).
 */
export interface AnswerCheck {
  outcome: CheckOutcome;
  items?: ItemResult[];
}

type Fields<T extends ItemCheck["type"]> = Omit<Extract<ItemCheck, { type: T }>, "type">;

export function checkAnswer(key: AnswerKey, attempt: string): AnswerCheck {
  if (key.check_type === "per_item") return checkPerItem(key.items, attempt);
  return { outcome: outcomeOf(asItem(key), attempt) };
}

/** A single-check key in the shape of a `per_item` item. */
export function asItem(key: Exclude<AnswerKey, { check_type: "per_item" }>): ItemCheck {
  const { check_type, ...fields } = key;
  return { type: check_type, ...fields } as ItemCheck;
}

/** Correct if the attempt is the key, or starts with it and goes on after punctuation: `Oui, car...`. */
export function checkExact(expected: string, attempt: string): boolean {
  const key = plain(expected);
  const text = plain(attempt);
  return [text, text.replace(ARTICLE, "")].some(
    (t) => t === key || (t.startsWith(key) && /^\s*[,.;:!?]/.test(t.slice(key.length))),
  );
}

/** Correct if the attempt names every element once and nothing else. */
export function checkSet(expected: string[], attempt: string): boolean {
  const elements = setElements(attempt).map(element);
  const keys = new Set(expected.map(element));
  return (
    elements.length === keys.size &&
    new Set(elements).size === keys.size &&
    elements.every((e) => keys.has(e))
  );
}

/** Correct on the exact sequence only. `normalize` reads `labels` (one element per label or block) or nothing. */
export function checkOrderedList(expected: string[], attempt: string, normalize?: string): boolean {
  const mode = normalize?.split(";")[0]?.trim();
  if (mode !== undefined && mode !== "labels") throw new Error("Unknown ordered_list normalize mode");
  const elements = listElements(attempt, expected);
  return (
    elements.length === expected.length && elements.every((e, i) => element(e) === element(expected[i] ?? ""))
  );
}

/** The number written with the key's unit, else the first number; within the tolerance, and with no other unit. */
export function checkNumeric(key: Fields<"numeric">, attempt: string): boolean {
  const numbers = numbersIn(attempt);
  const sameUnit = (word: string | undefined) =>
    key.unit !== undefined && word !== undefined && unitOf(word) === unitOf(key.unit);
  const found = numbers.find((n) => sameUnit(n.unit)) ?? numbers[0];
  if (!found) return false;
  if (key.unit !== undefined && found.unit !== undefined && UNITS.has(found.unit) && !sameUnit(found.unit)) {
    return false;
  }
  return Math.abs(found.value - key.expected) <= key.tolerance + 1e-9;
}

/** The first JSON object in the attempt has the key's fields, and only them, with equal values. */
export function checkJsonSchema(expected: Record<string, unknown>, attempt: string): boolean {
  const found = firstJsonObject(attempt);
  return found !== undefined && isDeepStrictEqual(found.value, expected);
}

/** Wrong if a code item is wrong; else `needs_judge` if a rubric item is left; else correct. */
export function checkPerItem(items: Record<string, ItemCheck>, attempt: string): AnswerCheck {
  const texts = itemTexts(items, attempt);
  const results = Object.entries(items).map(([id, item]) => ({
    id,
    outcome: outcomeOf(item, texts[id] ?? ""),
  }));
  const outcomes = new Set(results.map((r) => r.outcome));
  const outcome = outcomes.has("wrong") ? "wrong" : outcomes.has("needs_judge") ? "needs_judge" : "correct";
  return { outcome, items: results };
}

function outcomeOf(check: ItemCheck, text: string): CheckOutcome {
  switch (check.type) {
    case "rubric":
      // A part the attempt lacks is wrong by code, as for the other checks: no judge call.
      return text.trim() === "" ? "wrong" : "needs_judge";
    case "exact":
      return verdict(checkExact(check.expected, text));
    case "set":
      return verdict(checkSet(check.expected, text));
    case "ordered_list":
      return verdict(checkOrderedList(check.expected, text, check.normalize));
    case "numeric":
      return verdict(checkNumeric(check, text));
    case "json_schema":
      return verdict(checkJsonSchema(check.expected, text));
  }
}

const verdict = (ok: boolean): CheckOutcome => (ok ? "correct" : "wrong");

/**
 * The part of a free-text attempt each item grades. A labelled item gets its `splitItems` part. An
 * unlabelled one (`input`, `valid_F`): a JSON item gets the whole text, the others the text left once
 * the first JSON object and any `a)` marks are removed.
 */
export function itemTexts(items: Record<string, ItemCheck>, attempt: string): Record<string, string> {
  const parts = splitItems(attempt, Object.keys(items));
  const json = firstJsonObject(attempt);
  const rest = (json ? attempt.slice(0, json.start) + attempt.slice(json.end) : attempt)
    .replace(MAIN_MARKS, " ")
    .trim();
  return Object.fromEntries(
    Object.entries(items).map(([id, item]) => [
      id,
      labelOf(id) ? (parts[id] ?? "") : item.type === "json_schema" ? attempt : rest,
    ]),
  );
}

/**
 * Cuts a free-text attempt at the labels read from item IDs: `a1` is `a)` then `(1)`, `b_S1` is `b)` then
 * `S1`, `a_fits` is `a)`. A label the text lacks gives an empty part; an unlabelled ID gets the whole text.
 */
export function splitItems(attempt: string, ids: string[]): Record<string, string> {
  const labels = new Map(ids.map((id) => [id, labelOf(id)]));
  // Every `x)` in the text ends the part before it, even one no item uses.
  const letters = [...new Set(Array.from(attempt.matchAll(MAIN_MARKS), (m) => m[1] ?? ""))];
  const mains = cut(attempt, letters, mainMark);
  return Object.fromEntries(
    ids.map((id) => {
      const label = labels.get(id);
      if (!label) return [id, attempt.trim()];
      const part = mains.get(label.main) ?? "";
      if (!label.sub) return [id, part.trim()];
      const siblings = [...labels.values()].flatMap((l) => (l?.main === label.main && l.sub ? [l.sub] : []));
      return [id, (cut(part, siblings, subMark).get(label.sub) ?? "").trim()];
    }),
  );
}

interface Label {
  main: string;
  sub?: string;
}

function labelOf(id: string): Label | undefined {
  const m = /^([a-z])(?:(\d+)|_([A-Z]\d+)|_\w+)?$/.exec(id);
  if (!m?.[1]) return undefined;
  const sub = m[2] ?? m[3];
  return sub ? { main: m[1], sub } : { main: m[1] };
}

/** Not inside a word: the `a)` of `data)` is no label. */
const NOT_AFTER_WORD = "(?<![\\p{L}\\d_])";
const MAIN_MARKS = new RegExp(`${NOT_AFTER_WORD}([a-z])\\)`, "gu");
const mainMark = (label: string) => new RegExp(`${NOT_AFTER_WORD}${label}\\)`, "u");
const subMark = (label: string) =>
  /^\d+$/.test(label)
    ? new RegExp(`${NOT_AFTER_WORD}\\(?${label}\\)`, "u")
    : new RegExp(`${NOT_AFTER_WORD}${label}(?![\\p{L}\\d_])\\s*[:)]?`, "iu");

/** Each found label's text, up to the next found label. */
function cut(text: string, labels: string[], mark: (label: string) => RegExp): Map<string, string> {
  const found = labels.flatMap((label) => {
    const m = mark(label).exec(text);
    return m ? [{ label, start: m.index, end: m.index + m[0].length }] : [];
  });
  found.sort((a, b) => a.start - b.start);
  return new Map(found.map((f, i) => [f.label, text.slice(f.end, found[i + 1]?.start ?? text.length)]));
}

/** Set elements as written: split on `,` `;` `/` `+`, lines, `et`, `and`. */
export function setElements(attempt: string): string[] {
  return attempt
    .split(/[,;/+\n]|\s(?:et|and)\s/i)
    .map((e) => e.trim().replace(END_PUNCTUATION, "").trim())
    .filter((e) => e !== "");
}

/**
 * List elements as written: one per line (blocks from the UI), else split on `,`, `;` or arrows; numbering (`1)`, `(2)`, `3.`) dropped. When the
 * key is one-letter labels, `C A B` and `cab` are read letter by letter, and a sentence by the letters it cites.
 */
export function listElements(attempt: string, expected: string[]): string[] {
  const lines = attempt.split("\n").filter((l) => l.trim() !== "");
  const elements = (lines.length > 1 ? lines : attempt.split(/[,;]|->|→|=>|>/))
    .map((e) =>
      e
        .trim()
        .replace(/^\(?\d+[).]\s*/, "")
        .replace(END_PUNCTUATION, "")
        .trim(),
    )
    .filter((e) => e !== "");
  if (!expected.every((e) => /^[A-Za-z]$/.test(e))) return elements;
  const [only = ""] = elements;
  const written = elements.length !== 1 ? elements : /^\p{L}+$/u.test(only) ? [...only] : only.split(/\s+/);
  if (written.every((e) => /^[a-z]$/.test(element(e)))) return written;
  return citedLetters(attempt, expected) ?? elements;
}

/** Words around a bare list of letters. With any other word the text is a sentence, where `a` is a verb. */
const LIST_WORDS = new Set(
  "puis et ensuite enfin finalement d abord then and c est l ordre ma reponse en premier deuxieme troisieme quatrieme cinquieme dernier".split(
    " ",
  ),
);
/** `A mon avis`: the word "à" without its accent, not the letter. */
const A_WORD =
  /(?<![\p{L}\d_'])A(?= (?:mon|ma|priori|partir|la fin|la suite|chaque|ce|cause|première vue)(?!\p{L}))/gu;
/** Not inside a word, not `D'abord`, not `°C`. */
const LONE_LETTER = /(?<![\p{L}\d_°]|\p{L}')[A-Za-z](?![\p{L}\d_]|'\p{L})/gu;
/** Between two letters, these may reverse or cancel the order. */
const REVERSAL = /(?<!\p{L})(?:apres|avant|auparavant|abord|precedee?s?|ou|pas|non|ni|sauf)(?!\p{L})|[←<]/u;
/** Just before the first letter, these deny the order or start it from the end. */
const DENIAL = /(?<!\p{L})(?:pas|non|ni|sauf|avant)(?!\p{L})/u;
const BACKWARDS = /(?<!\p{L})(?:inverse|envers)(?!\p{L})/u;
const CLAUSE_END = /[,.;:!?\n]|(?<!\p{L})mais(?!\p{L})/u;
const RANKS = ["premier", "deuxieme", "troisieme", "quatrieme", "cinquieme"];
const RANK_WORD = new RegExp(`(?<!\\p{L})(?:(${RANKS.join("|")})|dernier)e?(?!\\p{L})`, "gu");

/**
 * The letters a text cites, in order, for a key of single letters: `C puis A et B`. Undefined when it cites none,
 * or when its words may mean another order than the one written (`C après A`): a wrong order must not pass.
 */
function citedLetters(attempt: string, expected: string[]): string[] | undefined {
  const label = [...expected]
    .map((e) => e.toUpperCase())
    .sort()
    .join("");
  const text = attempt
    .normalize("NFC")
    .replace(/[’‘]/g, "'")
    .replaceAll(MARK, " ")
    .replace(A_WORD, " ")
    // `CAB` inside a sentence: a word in capitals with every letter of the key once.
    .replace(/(?<![\p{L}\d_'])[A-Z]{2,}(?![\p{L}\d_'])/gu, (w) =>
      [...w].sort().join("") === label ? [...w].join(" ") : w,
    );
  const words = plain(text.replace(LONE_LETTER, " ")).match(/\p{L}+/gu) ?? [];
  const isList = words.every((w) => LIST_WORDS.has(w));
  const letters: string[] = [];
  const marked = text.replace(LONE_LETTER, (l) => {
    if (!isList && l !== l.toUpperCase()) return l;
    letters.push(l);
    return MARK;
  });
  if (letters.length === 0) return undefined;

  // The text around the letters: `parts[i]` comes after `i` of them.
  const parts = marked.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(MARK);
  const lead = parts[0]?.split(CLAUSE_END).at(-1) ?? "";
  if (DENIAL.test(lead) || parts.slice(1, -1).some((p) => REVERSAL.test(p))) return undefined;
  if (parts.some((p) => BACKWARDS.test(p))) return undefined;
  const last = parts.length - 1;
  const inPlace = parts.every((part, i) => {
    const near = i === last ? (part.split(CLAUSE_END)[0] ?? "") : part;
    // A rank is written just before its letter (`2) A`) or just after it (`A en deuxième`).
    return ranksIn(near, i > 0, i < last, expected.length).every((rank) => rank === i || rank === i + 1);
  });
  return inPlace ? letters : undefined;
}

/** Stands for a cited letter. */
const MARK = "\u0000";

/** Rank words, and the numbers that touch the letter before or after this part of the text. */
function ranksIn(part: string, afterLetter: boolean, beforeLetter: boolean, count: number): number[] {
  const digits = [
    afterLetter ? /^[\s):=(-]*(?:en )?(\d+)/.exec(part) : null,
    beforeLetter ? /(\d+)(?:ere?|e)?[\s).:=(-]*$/.exec(part) : null,
  ].flatMap((m) => (m ? [Number(m[1])] : []));
  const words = Array.from(part.matchAll(RANK_WORD), (m) => (m[1] ? RANKS.indexOf(m[1]) + 1 : count));
  return [...digits, ...words];
}

/** The first `{...}` that parses as a JSON object, and where it is in the text. */
export function firstJsonObject(
  text: string,
): { value: Record<string, unknown>; start: number; end: number } | undefined {
  for (let start = text.indexOf("{"); start !== -1; start = text.indexOf("{", start + 1)) {
    const end = closingBrace(text, start);
    if (end === undefined) continue;
    try {
      const value: unknown = JSON.parse(text.slice(start, end));
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return { value: value as Record<string, unknown>, start, end };
      }
    } catch {
      // Not JSON: try the next brace.
    }
  }
  return undefined;
}

/** The index after the brace that closes the one at `start`, skipping braces inside strings. */
function closingBrace(text: string, start: number): number | undefined {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i + 1;
  }
  return undefined;
}

/** `32 000` is one number (space, no-break or narrow no-break space); `1,5` is 1.5; `P1` is a name. */
const NUMBER = /(?<![\p{L}\d_])([-−])?(\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)|\d+(?:[.,]\d+)?)/gu;
/** Units a number may be written with. Only these can make a number wrong. */
const UNITS = new Set(["token", "ms", "s", "min", "h", "%", "°c", "°f", "c", "f", "ko", "mo", "go"]);

function numbersIn(text: string): { value: number; unit?: string }[] {
  return [...text.matchAll(NUMBER)].map((m) => {
    const value = Number((m[2] ?? "").replace(/[ \u00a0\u202f]/g, "").replace(",", ".")) * (m[1] ? -1 : 1);
    const word = /^\s*([\p{L}%°][\p{L}%°]*)/u.exec(text.slice(m.index + m[0].length))?.[1];
    return word ? { value, unit: unitOf(word) } : { value };
  });
}

/** No case, no plural: `Tokens` is `token`. */
function unitOf(word: string): string {
  const w = word.toLowerCase();
  return w.length > 2 ? w.replace(/s$/, "") : w;
}

const ARTICLE = /^(?:(?:le|la|les|un|une|des|the|a|an) |l')/;
const END_PUNCTUATION = /[.!?:]+$/;

/** No case, no accents, no quotes or backticks, spaces collapsed. Apostrophes stay: `l'eau`. */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[`"«»“”]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Two set or list elements are the same once compared as below. */
export function sameElement(a: string, b: string): boolean {
  return element(a) === element(b);
}

/** One set or list element, compared without case, accents, a leading article or end punctuation. */
function element(text: string): string {
  return plain(text).replace(END_PUNCTUATION, "").trim().replace(ARTICLE, "");
}
