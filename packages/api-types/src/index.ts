/** The JSON of the API's reading routes, shared with the web app. Types only: no server code, nothing at run time. */
import type { Chunk, Notion, NotionVisual } from "@boussole/course-pack";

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
