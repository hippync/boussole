import { z } from "zod";
import { NonEmpty, NotionId } from "./ids.ts";

/** The written hints of one exercise, levels 1 to 3, served by the effort gate (ADR 0008). */
export const WrittenHints = z.strictObject({ "1": NonEmpty, "2": NonEmpty, "3": NonEmpty });
export type WrittenHints = z.infer<typeof WrittenHints>;

/** Prewritten feedback for one misconception, used when an attempt matches a pattern. */
export const Feedback = z.strictObject({
  notion: NotionId,
  patterns: z.array(NonEmpty).min(1),
  text: NonEmpty,
});
export type Feedback = z.infer<typeof Feedback>;
