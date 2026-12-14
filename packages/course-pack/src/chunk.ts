import { z } from "zod";
import { MisconceptionId, NonEmpty, NOTION_ID, NotionId, Source } from "./ids.ts";

/** One teaching move (docs/ARCHITECTURE.md, chunking rules; meanings in the glossary, uses in ADR 0025). */
export const ChunkType = z.enum([
  "definition",
  "mechanism",
  "contrast",
  "background",
  "example",
  "summary",
  "rationale",
  "procedure",
  "pitfall",
  "exercise",
]);

/** Authored and stable: `<notion>/<type>-<n>`, like `agents.loop/definition-1`. */
export const ChunkId = z
  .string()
  .regex(new RegExp(`^${NOTION_ID.source.slice(1, -1)}/(${ChunkType.options.join("|")})-[1-9][0-9]*$`));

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
