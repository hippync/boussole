import type { AnswerKey, ItemCheck } from "./answer-key.ts";
import type { NotionVisual } from "./visual.ts";

/** What this check reads from one exercise: its statement text and its answer key. */
export interface ExerciseContent {
  statement: string;
  answerKey: AnswerKey;
}

/** Visual fields that structure it rather than show something. */
const VISUAL_STRUCTURE = new Set(["template", "notion", "tone", "chunk_ids", "id", "min_hint_level"]);

/** A number not glued to a letter or `_` (`P1`, `toolu_01` are names). `32 000` is one number (space, no-break or narrow no-break space). */
const NUMBER = /(?<![\p{L}\d_])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)|(?<![\p{L}\d_])\d+(?:[.,]\d+)?/gu;

/**
 * Values from the given exercises that a notion visual shows (ADR 0021): any number from a statement
 * or answer key, and any visual text equal to an answer (case ignored). Empty when the visual is clean.
 */
export function exerciseValuesIn(visual: NotionVisual, exercises: ExerciseContent[]): string[] {
  const numbers = new Set<number>();
  const answers = new Set<string>();
  for (const { statement, answerKey } of exercises) {
    for (const n of numbersIn(statement)) numbers.add(n);
    for (const answer of answersIn(answerKey)) {
      leaves(answer, new Set(), (value) => {
        if (typeof value === "number") return void numbers.add(value);
        for (const n of numbersIn(value)) numbers.add(n);
        answers.add(normalize(value));
      });
    }
  }

  const found = new Set<string>();
  leaves(visual, VISUAL_STRUCTURE, (value) => {
    if (typeof value === "number") {
      if (numbers.has(value)) found.add(String(value));
      return;
    }
    for (const n of numbersIn(value)) if (numbers.has(n)) found.add(String(n));
    const text = normalize(value);
    if (answers.has(text)) found.add(text);
  });
  return [...found];
}

/** The `expected` and `rubric` of a key and of each of its items. */
function answersIn(check: AnswerKey | ItemCheck): unknown[] {
  if ("items" in check) return Object.values(check.items).flatMap(answersIn);
  return "expected" in check ? [check.expected] : [check.rubric];
}

/** Calls `visit` on every string and number in `value`, skipping the fields named in `skip`. */
function leaves(value: unknown, skip: Set<string>, visit: (leaf: string | number) => void): void {
  if (typeof value === "string" || typeof value === "number") visit(value);
  else if (Array.isArray(value)) for (const v of value) leaves(v, skip, visit);
  else if (value !== null && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) if (!skip.has(key)) leaves(v, skip, visit);
  }
}

function numbersIn(text: string): number[] {
  return [...text.matchAll(NUMBER)].map((m) =>
    Number(m[0].replace(/[ \u00a0\u202f]/g, "").replace(",", ".")),
  );
}

function normalize(text: string): string {
  return text.trim().toLowerCase();
}
