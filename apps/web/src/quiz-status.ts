import type { NotionStatus, QuizStatuses } from "@boussole/api-types";
import { type Load, useLoad } from "./load.tsx";

export type Status = NotionStatus["status"];

/** The statuses when every one is known, or null: a count with one missing would be wrong. */
export const allKnown = (statuses: (Status | undefined)[]): Status[] | null =>
  statuses.every((s) => s !== undefined) ? statuses : null;

/** The student's quiz result per notion. A status not loaded is undefined, never "not taken". */
export function useQuizStatuses(): {
  load: Load<QuizStatuses>;
  of: (notionId: string) => Status | undefined;
} {
  const load = useLoad<QuizStatuses>("/quizzes");
  return { load, of: (id) => load.data?.quizzes.find((q) => q.notion_id === id)?.status };
}
