// Diagnosis of a wrong attempt, code first (docs/ARCHITECTURE.md, the student turn, step 6).
import type { Sql } from "@boussole/db";
import { feedbackForExercise, type MisconceptionFeedback } from "../solutions/feedback.ts";

/** `unknown` is left to the model's diagnosis (#46). */
export type Diagnosis = { kind: "known"; misconceptionId: string; feedback: string } | { kind: "unknown" };

/**
 * Only for an attempt the answer check found wrong: patterns do not see negation, so a right answer that
 * denies a misconception could match it. `sql` uses the harness role; `courseId` comes from the session.
 */
export async function diagnose(
  sql: Sql,
  courseId: string,
  exerciseId: string,
  attempt: string,
): Promise<Diagnosis> {
  const match = matchMisconception(attempt, await feedbackForExercise(sql, courseId, exerciseId));
  if (!match) return { kind: "unknown" };
  return { kind: "known", misconceptionId: match.misconceptionId, feedback: match.feedback };
}

/** The first candidate with a pattern whose words are all in one sentence of the attempt, in any order. */
export function matchMisconception(
  attempt: string,
  candidates: MisconceptionFeedback[],
): MisconceptionFeedback | undefined {
  const sentences = attempt.split(/[.!?\n]+/).map((s) => new Set(wordsOf(s)));
  return candidates.find((c) =>
    c.patterns.some((pattern) => {
      const words = wordsOf(pattern);
      return words.length > 0 && sentences.some((s) => words.every((w) => s.has(w)));
    }),
  );
}

/** Words without case or accents. An apostrophe separates words: `l'eau` is `l`, `eau`. */
function wordsOf(text: string): string[] {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return plain.match(/[\p{L}\p{N}_]+/gu) ?? [];
}
