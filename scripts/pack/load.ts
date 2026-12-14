import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AnswerKey, Chunk, Exercise, Feedback, Notion, WrittenHints } from "@boussole/course-pack";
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
/** Exercise ID → answer key. The file's `_warning` note is dropped. */
const AnswersFile = z
  .object({ _warning: z.string().optional() })
  .catchall(AnswerKey)
  .transform(({ _warning, ...answers }): Record<string, AnswerKey> => answers);

/**
 * Writes a course pack's public content (course, notions, misconceptions, exercises, chunks with embeddings)
 * and its solutions (answer keys, written hints, feedback) with the owner role.
 * Loading again replaces the course's content, so two loads give the same rows.
 */
export async function loadPack(sql: Sql, packDir: string, embedder: Embedder): Promise<void> {
  const map = read(packDir, "notion-map.json", NotionMapFile);
  const { exercises } = read(packDir, "exercises.json", ExercisesFile);
  const chunks = read(packDir, "chunks.json", ChunksFile);
  const courseId = map.course.id;
  const answers = read(packDir, "solutions/answers.json", AnswersFile);
  const { hints } = read(packDir, "solutions/hints.json", HintsFile);
  const { feedback } = read(packDir, "solutions/feedback.json", FeedbackFile);
  refuseIncompleteSolutions(exercises, Object.keys(map.misconceptions), answers, hints, feedback);
  refuseHiddenText(chunks, hints, feedback);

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
    // Solutions rows cascade from their exercise or misconception, deleted above.
    for (const [id, key] of Object.entries(answers)) {
      await tx`INSERT INTO solutions.answer_keys (course_id, exercise_id, check_type, answer)
               VALUES (${courseId}, ${id}, ${key.check_type}, ${tx.json(key)})`;
    }
    for (const [id, levels] of Object.entries(hints)) {
      for (const [level, body] of Object.entries(levels)) {
        await tx`INSERT INTO solutions.written_hints (course_id, exercise_id, level, body)
                 VALUES (${courseId}, ${id}, ${Number(level)}, ${body})`;
      }
    }
    for (const [id, f] of Object.entries(feedback)) {
      await tx`INSERT INTO solutions.feedback (course_id, misconception_id, notion_id, body, patterns)
               VALUES (${courseId}, ${id}, ${f.notion}, ${f.text}, ${tx.json(f.patterns)})`;
    }
  });
}

/**
 * Every exercise needs an answer key of its check type and three written hints, and every misconception
 * needs feedback, so the checker, the gate and the diagnosis always have what they read (ROADMAP, Phase 2).
 */
function refuseIncompleteSolutions(
  exercises: Exercise[],
  misconceptions: string[],
  answers: Record<string, AnswerKey>,
  hints: Record<string, WrittenHints>,
  feedback: Record<string, Feedback>,
): void {
  const errors: string[] = [];
  const exerciseIds = new Set(exercises.map((e) => e.id));
  for (const e of exercises) {
    const key = answers[e.id];
    if (!key) errors.push(`Exercise ${e.id} has no answer key in solutions/answers.json`);
    else if (key.check_type !== e.check_type)
      errors.push(
        `Exercise ${e.id} is ${e.check_type} in exercises.json but ${key.check_type} in solutions/answers.json`,
      );
    if (!hints[e.id]) errors.push(`Exercise ${e.id} has no written hints in solutions/hints.json`);
  }
  for (const id of Object.keys(answers))
    if (!exerciseIds.has(id))
      errors.push(`solutions/answers.json has an answer key for unknown exercise ${id}`);
  for (const id of Object.keys(hints))
    if (!exerciseIds.has(id)) errors.push(`solutions/hints.json has hints for unknown exercise ${id}`);
  for (const id of misconceptions)
    if (!feedback[id]) errors.push(`Misconception ${id} has no feedback in solutions/feedback.json`);
  for (const id of Object.keys(feedback))
    if (!misconceptions.includes(id))
      errors.push(`solutions/feedback.json has feedback for unknown misconception ${id}`);
  if (errors.length > 0) throw new Error(errors.join("\n"));
}

/**
 * Chunks are visible to students and to the model. A chunk that repeats a written hint or a feedback text
 * would serve it before the effort gate allows it, so the load stops (docs/ARCHITECTURE.md, chunking rule 5).
 */
function refuseHiddenText(
  chunks: Chunk[],
  hints: Record<string, WrittenHints>,
  feedback: Record<string, Feedback>,
): void {
  const hidden: { name: string; text: string }[] = [];
  for (const [exercise, levels] of Object.entries(hints)) {
    for (const [level, text] of Object.entries(levels))
      hidden.push({ name: `hint ${exercise} level ${level}`, text });
  }
  for (const [id, f] of Object.entries(feedback)) {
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
