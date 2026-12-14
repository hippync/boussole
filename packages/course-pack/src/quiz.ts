import { z } from "zod";
import { NonEmpty, NotionId } from "./ids.ts";

const QuizQuestionId = z.string().regex(/^[A-Za-z0-9_-]+$/);

/** Shown by the app next to the options, never one of them (ADR 0012). */
const DONT_KNOW = "je ne sais pas";

/** A mastery quiz question as the student sees it (`quiz.json`). The answer is in `QuizAnswer`. */
export const QuizQuestion = z.strictObject({
  id: QuizQuestionId,
  notion: NotionId,
  text: NonEmpty,
  options: z
    .array(NonEmpty)
    .min(2)
    .refine((xs) => new Set(xs).size === xs.length, "Options must differ")
    .refine(
      (xs) => xs.every((x) => x.trim().toLowerCase() !== DONT_KNOW),
      "« Je ne sais pas » is kept apart",
    ),
});
export type QuizQuestion = z.infer<typeof QuizQuestion>;

/** The correct option of one question (`solutions/quiz-answers.json`), as an index into its options. */
export const QuizAnswer = z.strictObject({
  question: QuizQuestionId,
  correct: z.int().nonnegative(),
  why: NonEmpty,
});
export type QuizAnswer = z.infer<typeof QuizAnswer>;
