import { z } from "zod";

/** Where a notion or chunk comes from (ADR 0013). */
export const Source = z.enum(["prof", "hors_cours", "perso"]);

/** `agents.tool_calling`: course prefix, dot, snake_case name. */
export const NOTION_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
export const NotionId = z.string().regex(NOTION_ID);

/** `model_executes_tool`. */
export const MisconceptionId = z.string().regex(/^[a-z][a-z0-9_]*$/);

/** `E4`, or any short token. */
export const ExerciseId = z.string().regex(/^[A-Za-z0-9_-]+$/);

export const NonEmpty = z.string().trim().min(1);
