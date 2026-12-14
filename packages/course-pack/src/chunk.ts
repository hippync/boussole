import { z } from "zod";
import { MisconceptionId, NonEmpty, NotionId, Source } from "./ids.ts";

/** One teaching move (docs/ARCHITECTURE.md, chunking rules). */
export const ChunkType = z.enum(["definition", "example", "pitfall", "exercise"]);

/** Authored and stable: `<notion>/<type>-<n>`, like `agents.loop/definition-1`. */
export const ChunkId = z
  .string()
  .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+\/(definition|example|pitfall|exercise)-[1-9][0-9]*$/);

export const Chunk = z
  .strictObject({
    id: ChunkId,
    notion: NotionId,
    type: ChunkType,
    source: Source,
    section: NonEmpty,
    misconception: MisconceptionId.optional(),
    text: NonEmpty,
  })
  .refine((c) => c.id.startsWith(`${c.notion}/${c.type}-`), {
    message: "Chunk ID must start with its own notion and type",
    path: ["id"],
  });
export type Chunk = z.infer<typeof Chunk>;
