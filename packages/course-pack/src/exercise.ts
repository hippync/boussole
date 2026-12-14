import { z } from "zod";
import { ExerciseId, MisconceptionId, NotionId, Source } from "./ids.ts";

/** How an attempt is graded (ADR 0009). Only `rubric` needs the judge. */
export const CheckType = z.enum([
  "exact",
  "set",
  "ordered_list",
  "numeric",
  "json_schema",
  "per_item",
  "rubric",
]);

export const Exercise = z.strictObject({
  id: ExerciseId,
  notion: NotionId,
  check_type: CheckType,
  misconceptions: z.array(MisconceptionId),
  /** Attempts the student may have checked. */
  max_checks: z.int().positive(),
  source: Source,
});
export type Exercise = z.infer<typeof Exercise>;
