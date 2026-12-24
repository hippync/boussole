// The mastery quiz (ADR 0012): served, graded and saved by code, with no model call.
import type { Sql } from "@boussole/db";
import { type QuizKey, quizKeysFor } from "../solutions/quiz-answers.ts";

/** `userId` and `courseId` come from the session. */
export interface QuizStudent {
  userId: string;
  courseId: string;
}

/** What the student sees before submitting: never the correct option. */
export interface ShownQuestion {
  id: string;
  text: string;
  options: string[];
}

/** `choice` is an index into the question's options, null for « Je ne sais pas ». */
export interface QuizChoice {
  questionId: string;
  choice: number | null;
}

/** `unknown` is « Je ne sais pas », kept apart from a wrong answer. */
type QuizResult = "right" | "wrong" | "unknown";

export interface QuizCorrection {
  notion_id: string;
  questions: { id: string; result: QuizResult; choice: number | null; correct: number; why: string }[];
  score: number;
  total: number;
  mastered: boolean;
}

export type QuizSubmitResult =
  { ok: true; correction: QuizCorrection } | { ok: false; error: "unknown_notion" | "invalid_answers" };

export interface NotionStatus {
  notion_id: string;
  status: "not_taken" | "not_mastered" | "mastered";
}

export interface Quiz {
  /** In order; empty for a notion the course does not have. */
  questions(courseId: string, notionId: string): Promise<ShownQuestion[]>;
  /** The only way to the correction. Refused with nothing saved unless each question has exactly one answer. */
  submit(submission: QuizStudent & { notionId: string; answers: QuizChoice[] }): Promise<QuizSubmitResult>;
  /** Every notion of the course, by ID, from the student's latest submission. */
  statuses(student: QuizStudent): Promise<NotionStatus[]>;
}

/** `app` reads the questions to show: that role cannot reach the answers. `harness` grades and saves. */
export function createQuiz({ app, harness }: { app: Sql; harness: Sql }): Quiz {
  return {
    async questions(courseId, notionId) {
      return app<ShownQuestion[]>`
        SELECT id, text, options FROM quiz_questions
        WHERE course_id = ${courseId} AND notion_id = ${notionId} ORDER BY position`;
    },

    async submit({ userId, courseId, notionId, answers }) {
      const keys = await quizKeysFor(harness, courseId, notionId);
      if (keys.length === 0) return { ok: false, error: "unknown_notion" };
      const graded = grade(keys, answers);
      if (!graded) return { ok: false, error: "invalid_answers" };

      const score = graded.filter((g) => g.result === "right").length;
      const total = graded.length;
      const saved = graded.map(({ key, choice, result }) => ({
        question_id: key.id,
        question: key.text,
        choice,
        option: choice === null ? null : (key.options[choice] ?? null),
        result,
      }));
      await harness`
        INSERT INTO quiz_submissions (user_id, course_id, notion_id, answers, score, total)
        VALUES (${userId}, ${courseId}, ${notionId}, ${harness.json(saved)}, ${score}, ${total})`;
      const questions = graded.map(({ key, choice, result }) => ({
        id: key.id,
        result,
        choice,
        correct: key.correct,
        why: key.why,
      }));
      return {
        ok: true,
        correction: { notion_id: notionId, questions, score, total, mastered: score === total },
      };
    },

    async statuses({ userId, courseId }) {
      return harness<NotionStatus[]>`
        SELECT n.id AS notion_id,
               CASE WHEN s.mastered IS NULL THEN 'not_taken'
                    WHEN s.mastered THEN 'mastered' ELSE 'not_mastered' END AS status
        FROM notions n LEFT JOIN LATERAL (
          SELECT mastered FROM quiz_submissions
          WHERE user_id = ${userId} AND course_id = n.course_id AND notion_id = n.id
          ORDER BY id DESC LIMIT 1) s ON true
        WHERE n.course_id = ${courseId}
        ORDER BY n.id`;
    },
  };
}

/** Null when a question is missing, unknown or repeated, or an option does not exist. */
function grade(keys: QuizKey[], answers: QuizChoice[]) {
  const choices = new Map(answers.map((a) => [a.questionId, a.choice]));
  // As many answers as questions, and one for each: none is left for a repeated or an unknown question.
  if (answers.length !== keys.length) return null;
  const graded: { key: QuizKey; choice: number | null; result: QuizResult }[] = [];
  for (const key of keys) {
    const choice = choices.get(key.id);
    if (choice === undefined || (choice !== null && !(choice in key.options))) return null;
    const result = choice === null ? "unknown" : choice === key.correct ? "right" : "wrong";
    graded.push({ key, choice, result });
  }
  return graded;
}
