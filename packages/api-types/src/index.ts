/** The JSON of the API's reading, tutoring and quiz routes, shared with the web app. Types only: no server code, nothing at run time. */
import type { AnswerVsExpected, Chunk, Notion, NotionVisual } from "@boussole/course-pack";

/** GET /course */
export interface CourseView {
  title: string;
  /** In course order. */
  notions: { id: string; title: string; prerequisites: string[]; exercise_count: number }[];
}

export interface Passage {
  id: string;
  type: Exclude<Chunk["type"], "pitfall" | "exercise">;
  source: Notion["source"];
  /** Markdown. */
  text: string;
}

/** GET /notions/:id */
export interface NotionView {
  id: string;
  title: string;
  source: Notion["source"];
  /** In reading order. */
  passages: Passage[];
  /** Those of hint level 0 only. */
  visuals: NotionVisual[];
  /** Exercise IDs, in order. */
  exercises: string[];
}

/** GET /exercises/:id. `hint_level` and `checks_left` mean the same as in a tutoring reply. */
export interface ExerciseView {
  id: string;
  notion: { id: string; title: string };
  /** Markdown. */
  statement: string;
  hint_level: 0 | 1 | 2 | 3;
  checks_left: number;
  max_checks: number;
  /** The unlocked hints only, lowest level first. */
  hints: { level: number; body: string }[];
}

/**
 * What the student receives for a turn: POST /exercises/:id/attempts, /hints or /messages, and POST /messages. Never
 * the number of model calls nor the tokens: on a `per_item` exercise, a judge call says that every item code grades is
 * right (docs/SECURITY.md, checker as oracle). The trace keeps both.
 */
export interface TutorReply {
  reply: string;
  hint_level: 0 | 1 | 2 | 3;
  refusal: boolean;
  /** Only on an attempt: a hint or a question must not overwrite the attempt's tag. */
  misconception?: string | null;
  /** Only on an attempt. The overall verdict, never which item is wrong. */
  answer_check?: "correct" | "wrong" | "not_checked";
  checks_left?: number | null;
  /** The exercise the turn was about, matched by the server; null when none was. */
  exercise_id: string | null;
  /** Only when a model reply was asked for: it cites visible chunks the validator accepted. */
  grounded?: boolean;
  visual?: NotionVisual | AnswerVsExpected;
}

/** The `error` of a tutoring route's 4xx answer, beside `unauthenticated`. */
export type TutorError = "bad_request" | "text_too_long" | "unknown_exercise" | "turn_in_progress";

/** GET /quizzes: every notion of the course, by ID. */
export interface QuizStatuses {
  quizzes: NotionStatus[];
}

/** From the student's latest submission. */
export interface NotionStatus {
  notion_id: string;
  status: "not_taken" | "not_mastered" | "mastered";
}

/** GET /quizzes/:notionId */
export interface QuizView {
  notion_id: string;
  /** In order. */
  questions: QuizQuestionView[];
}

/** What the student sees before submitting: never the correct option. Plain text, not Markdown. */
export interface QuizQuestionView {
  id: string;
  text: string;
  options: string[];
}

/** The body of POST /quizzes/:notionId/submissions: one answer per question. */
export interface QuizSubmission {
  /** `choice` is an index into the question's options, null for « Je ne sais pas ». */
  answers: { question_id: string; choice: number | null }[];
}

/** The reply to a submission: the only way to the correct options. */
export interface QuizCorrection {
  notion_id: string;
  questions: {
    id: string;
    /** `unknown` is « Je ne sais pas », kept apart from a wrong answer. */
    result: "right" | "wrong" | "unknown";
    choice: number | null;
    correct: number;
    why: string;
  }[];
  score: number;
  total: number;
  mastered: boolean;
}

/** The `error` of a quiz route's 4xx answer, beside `unauthenticated`. */
export type QuizError = "bad_request" | "body_too_large" | "unknown_notion" | "invalid_answers";

/** Characters of a student's text. A type, so the API and the page cannot name two different limits. */
export type MaxTextLength = 4000;
