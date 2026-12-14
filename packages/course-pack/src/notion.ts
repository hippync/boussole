import { z } from "zod";
import { ExerciseId, MisconceptionId, NonEmpty, NotionId, Source } from "./ids.ts";
import { AUTHORED_TEMPLATES } from "./visual.ts";

export const Notion = z
  .strictObject({
    id: NotionId,
    title: NonEmpty,
    prerequisites: z.array(NotionId),
    source: Source,
    misconceptions: z.array(MisconceptionId),
    exercises: z.array(ExerciseId),
    /** The template of the notion visual, if it has one. */
    visual: z.enum(AUTHORED_TEMPLATES).nullable(),
  })
  .refine((n) => !n.prerequisites.includes(n.id), {
    message: "A notion cannot be its own prerequisite",
    path: ["prerequisites"],
  });
export type Notion = z.infer<typeof Notion>;
