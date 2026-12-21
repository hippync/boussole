import { z } from "zod";

/** The JSON the model replies with (ADR 0006). The validator checks it before it is shown. */
export const Reply = z.strictObject({
  hint_level: z.int().min(0).max(3),
  /** The written hint of that level, as stored. Empty at level 0, which has none. */
  hint: z.string(),
  /** The model's sentences linking the hint to the attempt (ADR 0008). */
  phrasing: z.string(),
  chunk_ids: z.array(z.string()),
  /** Checked against the template schemas (ADR 0011). */
  visual: z.unknown().optional(),
});
export type Reply = z.infer<typeof Reply>;
