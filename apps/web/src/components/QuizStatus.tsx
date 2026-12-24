import { TEXTS } from "../pages/quiz-texts.ts";
import type { Status } from "../quiz-status.ts";
import "./QuizStatus.css";

/** A notion's quiz result, in words. Nothing while it is not known. */
export function QuizStatus({ status }: { status: Status | undefined }) {
  return status ? <span className={`quiz-status ${status}`}>{TEXTS.status[status]}</span> : null;
}
