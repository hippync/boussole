import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Chunk, Exercise, Feedback, Notion, WrittenHints } from "@boussole/course-pack";
import type { Sql } from "@boussole/db";
import { z } from "zod";
import { EMBEDDING_DIMENSIONS, type Embedder } from "./embedder.ts";

const NotionMapFile = z.object({
  course: z.object({ id: z.string().min(1), title: z.string().min(1) }),
  notions: z.array(Notion),
  misconceptions: z.record(z.string(), z.string().min(1)),
});
const ExercisesFile = z.object({ exercises: z.array(Exercise) });
const ChunksFile = z.array(Chunk);
const HintsFile = z.object({ hints: z.record(z.string(), WrittenHints) });
const FeedbackFile = z.object({ feedback: z.record(z.string(), Feedback) });

/**
 * Writes a course pack's public content (course, notions, misconceptions, exercises, chunks with embeddings)
 * with the owner role. Loading again replaces the course's content, so two loads give the same rows.
 */
export async function loadPack(sql: Sql, packDir: string, embedder: Embedder): Promise<void> {
  const map = read(packDir, "notion-map.json", NotionMapFile);
  const { exercises } = read(packDir, "exercises.json", ExercisesFile);
  const chunks = read(packDir, "chunks.json", ChunksFile);
  const courseId = map.course.id;
  refuseHiddenText(packDir, chunks);

  // A short path header keeps code-only chunks findable (docs/ARCHITECTURE.md, chunking rule 4).
  const titles = new Map(map.notions.map((n) => [n.id, n.title]));
  const vectors = await embedder.embed(
    chunks.map((c) => `${map.course.title} › ${titles.get(c.notion) ?? c.notion}\n\n${c.text}`),
  );
  const rows = chunks.map((chunk, i) => {
    const v = vectors[i];
    if (v?.length !== EMBEDDING_DIMENSIONS)
      throw new Error(`Chunk ${chunk.id} has no ${EMBEDDING_DIMENSIONS}-number embedding`);
    return { chunk, embedding: `[${v.join(",")}]` };
  });

  await sql.begin(async (tx) => {
    await tx`INSERT INTO courses (id, title) VALUES (${courseId}, ${map.course.title})
             ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title`;
    // Notions cascade to exercises and chunks.
    await tx`DELETE FROM notions WHERE course_id = ${courseId}`;
    await tx`DELETE FROM misconceptions WHERE course_id = ${courseId}`;

    for (const [id, label] of Object.entries(map.misconceptions)) {
      await tx`INSERT INTO misconceptions (course_id, id, label) VALUES (${courseId}, ${id}, ${label})`;
    }
    for (const n of map.notions) {
      await tx`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions, visual)
               VALUES (${courseId}, ${n.id}, ${n.title}, ${n.source}, ${n.prerequisites}, ${n.misconceptions}, ${n.visual})`;
    }
    for (const e of exercises) {
      await tx`INSERT INTO exercises (course_id, id, notion_id, check_type, misconceptions, max_checks, source)
               VALUES (${courseId}, ${e.id}, ${e.notion}, ${e.check_type}, ${e.misconceptions}, ${e.max_checks}, ${e.source})`;
    }
    for (const { chunk: c, embedding } of rows) {
      await tx`INSERT INTO chunks (course_id, id, notion_id, type, source, section, misconception_id, text, embedding)
               VALUES (${courseId}, ${c.id}, ${c.notion}, ${c.type}, ${c.source}, ${c.section},
                       ${c.misconception ?? null}, ${c.text}, ${embedding}::vector)`;
    }
  });
}

/**
 * Chunks are visible to students and to the model. A chunk that repeats a written hint or a feedback text
 * would serve it before the effort gate allows it, so the load stops (docs/ARCHITECTURE.md, chunking rule 5).
 */
function refuseHiddenText(packDir: string, chunks: Chunk[]): void {
  const hidden: { name: string; text: string }[] = [];
  for (const [exercise, levels] of Object.entries(read(packDir, "solutions/hints.json", HintsFile).hints)) {
    for (const [level, text] of Object.entries(levels))
      hidden.push({ name: `hint ${exercise} level ${level}`, text });
  }
  for (const [id, f] of Object.entries(read(packDir, "solutions/feedback.json", FeedbackFile).feedback)) {
    hidden.push({ name: `feedback ${id}`, text: f.text });
  }
  for (const chunk of chunks) {
    const found = hidden.filter((h) => normalize(chunk.text).includes(normalize(h.text)));
    if (found.length > 0) {
      throw new Error(
        `Chunk ${chunk.id} contains ${found.map((h) => h.name).join(", ")}. Remove it from chunks.json.`,
      );
    }
  }
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function read<T>(packDir: string, file: string, schema: z.ZodType<T>): T {
  const result = schema.safeParse(JSON.parse(readFileSync(join(packDir, file), "utf8")));
  if (!result.success) throw new Error(`${file} is not valid:\n${z.prettifyError(result.error)}`);
  return result.data;
}
