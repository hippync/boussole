import type { AnswerKey, ItemCheck } from "./answer-key.ts";
import type { NotionVisual } from "./visual.ts";

/** An exercise as this check needs it: the statement text and its answer key. */
export interface ExerciseValues {
  statement: string;
  answerKey: AnswerKey;
}

/** Fields that structure a visual rather than show something. */
const STRUCTURE = new Set(["template", "notion", "tone", "chunk_ids", "id", "min_hint_level"]);

/** A number not glued to a letter (`P1` is a name). `32 000` is one number (space, no-break or narrow no-break space). */
const NUMBER = /(?<![\p{L}\d])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)|(?<![\p{L}\d])\d+(?:[.,]\d+)?/gu;

/**
 * Values from the given exercises that a notion visual shows (ADR 0021): any number from a statement
 * or answer key, and any visual text equal to an answer (case ignored). Empty when the visual is clean.
 */
export function exerciseValuesIn(visual: NotionVisual, exercises: ExerciseValues[]): string[] {
  const numbers = new Set<number>();
  const answers = new Set<string>();
  for (const { statement, answerKey } of exercises) {
    for (const n of numbersIn(statement)) numbers.add(n);
    collectAnswers(answerKey, numbers, answers);
  }

  const found = new Set<string>();
  walk(visual, (value) => {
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

function collectAnswers(check: AnswerKey | ItemCheck, numbers: Set<number>, answers: Set<string>): void {
  if ("items" in check) {
    for (const item of Object.values(check.items)) collectAnswers(item, numbers, answers);
  } else if ("expected" in check) {
    walk(check.expected, (value) => {
      if (typeof value === "number") numbers.add(value);
      else answers.add(normalize(value));
    });
  }
}

/** Calls `visit` on every string and number leaf, skipping structure fields. */
function walk(value: unknown, visit: (leaf: string | number) => void): void {
  if (typeof value === "string" || typeof value === "number") visit(value);
  else if (Array.isArray(value)) for (const v of value) walk(v, visit);
  else if (value !== null && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) if (!STRUCTURE.has(key)) walk(v, visit);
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
