import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AnswerKey,
  Chunk,
  Exercise,
  Feedback,
  exerciseValuesIn,
  Notion,
  NotionVisual,
  QuizAnswer,
  QuizQuestion,
  WrittenHints,
} from "@boussole/course-pack";
import type { Sql } from "@boussole/db";
import { z } from "zod";
import {
  chunkEmbeddingText,
  EMBEDDING_DIMENSIONS,
  type Embedder,
} from "../../packages/harness/src/loop/embedder.ts";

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
const QuizFile = z.object({ questions: z.array(QuizQuestion) });
const QuizAnswersFile = z.object({ answers: z.array(QuizAnswer) });
const VisualsFile = z.object({ visuals: z.array(NotionVisual) });

/** The lead of an exercise chunk, `**E7 (notion 4).**`: names the exercise, is not part of its statement. */
const EXERCISE_LEAD = /^\*\*(\w+) \(notion \d+\)\.\*\*\s*/;

/** The mastery quiz asks 3 questions per notion (ROADMAP, Phase 2; ADR 0012). */
const QUESTIONS_PER_NOTION = 3;

/**
 * Writes a course pack's public content (course, notions, misconceptions, exercises, chunks with embeddings,
 * quiz questions, notion visuals) and its solutions (answer keys, written hints, feedback, quiz answers) with the owner role.
 * Loading again gives the same rows. Notions and exercises are updated in place, because students' hint state goes
 * with its exercise (#52); the rest is replaced. An exercise no longer in the pack takes its hint states with it.
 */
export async function loadPack(sql: Sql, packDir: string, embedder: Embedder): Promise<void> {
  const map = read(packDir, "notion-map.json", NotionMapFile);
  const { exercises } = read(packDir, "exercises.json", ExercisesFile);
  const chunks = read(packDir, "chunks.json", ChunksFile);
  const courseId = map.course.id;
  const answers = read(packDir, "solutions/answers.json", AnswersFile);
  const { hints } = read(packDir, "solutions/hints.json", HintsFile);
  const { feedback } = read(packDir, "solutions/feedback.json", FeedbackFile);
  const { questions } = read(packDir, "quiz.json", QuizFile);
  const { answers: quizAnswers } = read(packDir, "solutions/quiz-answers.json", QuizAnswersFile);
  const { visuals } = read(packDir, "visuals.json", VisualsFile);
  refuseDuplicateIds(map.notions, exercises);
  refuseIncompleteSolutions(exercises, Object.keys(map.misconceptions), answers, hints, feedback);
  refuseIncompleteQuiz(
    map.notions.map((n) => n.id),
    questions,
    quizAnswers,
  );
  refuseBadVisuals(map.notions, chunks, exercises, answers, visuals);
  refuseHiddenText(chunks, hints, feedback);

  const titles = new Map(map.notions.map((n) => [n.id, n.title]));
  const vectors = await embedder.embed(
    chunks.map((c) => chunkEmbeddingText(map.course.title, titles.get(c.notion) ?? c.notion, c.text)),
  );
  const rows = chunks.map((chunk, i) => {
    const v = vectors[i];
    if (v?.length !== EMBEDDING_DIMENSIONS)
      throw new Error(`Chunk ${chunk.id} has no ${EMBEDDING_DIMENSIONS}-number embedding`);
    return { chunk, embedding: `[${v.join(",")}]` };
  });

  const lostStates = await sql.begin(async (tx) => {
    await tx`INSERT INTO courses (id, title) VALUES (${courseId}, ${map.course.title})
             ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title`;
    for (const [i, n] of map.notions.entries()) {
      await tx`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions, visual, position)
               VALUES (${courseId}, ${n.id}, ${n.title}, ${n.source}, ${n.prerequisites}, ${n.misconceptions}, ${n.visual},
                       ${i + 1})
               ON CONFLICT (course_id, id) DO UPDATE
               SET title = EXCLUDED.title, source = EXCLUDED.source, prerequisites = EXCLUDED.prerequisites,
                   misconceptions = EXCLUDED.misconceptions, visual = EXCLUDED.visual,
                   position = EXCLUDED.position`;
    }
    for (const e of exercises) {
      await tx`INSERT INTO exercises (course_id, id, notion_id, check_type, misconceptions, max_checks, source)
               VALUES (${courseId}, ${e.id}, ${e.notion}, ${e.check_type}, ${e.misconceptions}, ${e.max_checks}, ${e.source})
               ON CONFLICT (course_id, id) DO UPDATE
               SET notion_id = EXCLUDED.notion_id, check_type = EXCLUDED.check_type,
                   misconceptions = EXCLUDED.misconceptions, max_checks = EXCLUDED.max_checks,
                   source = EXCLUDED.source`;
    }

    // After the upserts, so an exercise that moved out of a removed notion does not go with it.
    // The lock keeps a turn from adding a hint state between the count and the delete.
    const removed = (
      await tx<{ id: string }[]>`SELECT id FROM exercises
                                 WHERE course_id = ${courseId} AND id <> ALL(${exercises.map((e) => e.id)})
                                 FOR UPDATE`
    ).map((e) => e.id);
    const lost = await tx<{ exercise_id: string; states: number }[]>`
      SELECT exercise_id, count(*)::int AS states FROM hint_state
      WHERE course_id = ${courseId} AND exercise_id = ANY(${removed})
      GROUP BY exercise_id ORDER BY exercise_id`;
    await tx`DELETE FROM exercises WHERE course_id = ${courseId} AND id = ANY(${removed})`;
    await tx`DELETE FROM notions WHERE course_id = ${courseId} AND id <> ALL(${map.notions.map((n) => n.id)})`;

    // No student row points at the rest: delete it and insert it again. Feedback cascades from its
    // misconception, a quiz answer from its question.
    await tx`DELETE FROM misconceptions WHERE course_id = ${courseId}`;
    await tx`DELETE FROM chunks WHERE course_id = ${courseId}`;
    await tx`DELETE FROM quiz_questions WHERE course_id = ${courseId}`;
    await tx`DELETE FROM notion_visuals WHERE course_id = ${courseId}`;
    await tx`DELETE FROM solutions.answer_keys WHERE course_id = ${courseId}`;
    await tx`DELETE FROM solutions.written_hints WHERE course_id = ${courseId}`;

    for (const [id, label] of Object.entries(map.misconceptions)) {
      await tx`INSERT INTO misconceptions (course_id, id, label) VALUES (${courseId}, ${id}, ${label})`;
    }
    // chunks.json is in reading order.
    for (const [i, { chunk: c, embedding }] of rows.entries()) {
      await tx`INSERT INTO chunks (course_id, id, notion_id, type, source, section, misconception_id, text, embedding,
                                   position)
               VALUES (${courseId}, ${c.id}, ${c.notion}, ${c.type}, ${c.source}, ${c.section},
                       ${c.misconception ?? null}, ${c.text}, ${embedding}::vector, ${i + 1})`;
    }
    // A question's position is its order among its notion's questions in quiz.json.
    const positions = new Map<string, number>();
    for (const q of questions) {
      const position = (positions.get(q.notion) ?? 0) + 1;
      positions.set(q.notion, position);
      await tx`INSERT INTO quiz_questions (course_id, id, notion_id, position, text, options)
               VALUES (${courseId}, ${q.id}, ${q.notion}, ${position}, ${q.text}, ${q.options})`;
    }
    // Same for a visual: its order among its notion's visuals in visuals.json.
    const visualPositions = new Map<string, number>();
    for (const v of visuals) {
      const position = (visualPositions.get(v.notion) ?? 0) + 1;
      visualPositions.set(v.notion, position);
      await tx`INSERT INTO notion_visuals (course_id, notion_id, position, template, min_hint_level, chunk_ids, visual)
               VALUES (${courseId}, ${v.notion}, ${position}, ${v.template}, ${v.min_hint_level}, ${v.chunk_ids},
                       ${tx.json(v)})`;
    }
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
    for (const a of quizAnswers) {
      await tx`INSERT INTO solutions.quiz_answers (course_id, question_id, correct, why)
               VALUES (${courseId}, ${a.question}, ${a.correct}, ${a.why})`;
    }
    return lost;
  });

  // Only once the transaction is committed. Counts and exercise IDs only, never a student.
  if (lostStates.length > 0) {
    const total = lostStates.reduce((sum, l) => sum + l.states, 0);
    const ids = lostStates.map((l) => l.exercise_id).join(", ");
    console.log(`Hint states deleted with exercises no longer in the pack: ${total} (${ids}).`);
  }
}

/** Updating in place would let the last of two rows with the same ID win silently. */
function refuseDuplicateIds(notions: Notion[], exercises: Exercise[]): void {
  const twice = (ids: string[]) => new Set(ids.filter((id, i) => ids.indexOf(id) !== i));
  const errors = [
    ...[...twice(notions.map((n) => n.id))].map((id) => `notion-map.json has notion ${id} twice`),
    ...[...twice(exercises.map((e) => e.id))].map((id) => `exercises.json has exercise ${id} twice`),
  ];
  if (errors.length > 0) throw new Error(errors.join("\n"));
}

/**
 * Every notion needs its 3 quiz questions, and every question exactly one answer that names one of its
 * options, so the quiz can always be graded (#17).
 */
function refuseIncompleteQuiz(notions: string[], questions: QuizQuestion[], answers: QuizAnswer[]): void {
  const errors: string[] = [];
  const byId = new Map<string, QuizQuestion>();
  for (const q of questions) {
    if (byId.has(q.id)) errors.push(`quiz.json has question ${q.id} twice`);
    byId.set(q.id, q);
    if (!notions.includes(q.notion)) errors.push(`Quiz question ${q.id} is for unknown notion ${q.notion}`);
  }
  for (const n of notions) {
    const count = questions.filter((q) => q.notion === n).length;
    if (count !== QUESTIONS_PER_NOTION)
      errors.push(`Notion ${n} has ${count} quiz questions in quiz.json, not ${QUESTIONS_PER_NOTION}`);
  }
  const answered = new Set<string>();
  for (const a of answers) {
    const q = byId.get(a.question);
    if (!q) errors.push(`solutions/quiz-answers.json has an answer for unknown question ${a.question}`);
    else if (a.correct >= q.options.length)
      errors.push(`Quiz question ${a.question} has no option ${a.correct} (it has ${q.options.length})`);
    if (answered.has(a.question))
      errors.push(`solutions/quiz-answers.json answers question ${a.question} twice`);
    answered.add(a.question);
  }
  for (const id of byId.keys())
    if (!answered.has(id)) errors.push(`Quiz question ${id} has no answer in solutions/quiz-answers.json`);
  if (errors.length > 0) throw new Error(errors.join("\n"));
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
 * A notion visual has the template its notion names in notion-map.json, cites chunks that exist, and shows
 * no value from its notion's exercises, statement or answer key (ADR 0021).
 */
function refuseBadVisuals(
  notions: Notion[],
  chunks: Chunk[],
  exercises: Exercise[],
  answers: Record<string, AnswerKey>,
  visuals: NotionVisual[],
): void {
  const errors: string[] = [];
  for (const n of notions) {
    const own = visuals.filter((v) => v.notion === n.id);
    if (n.visual && !own.some((v) => v.template === n.visual))
      errors.push(`Notion ${n.id} has no ${n.visual} visual in visuals.json`);
    for (const v of own)
      if (v.template !== n.visual)
        errors.push(`Notion ${n.id} has a ${v.template} visual, but notion-map.json names ${n.visual}`);
  }

  const chunkIds = new Set(chunks.map((c) => c.id));
  const statements = new Map<string, string>();
  for (const c of chunks) {
    const lead = c.type === "exercise" ? EXERCISE_LEAD.exec(c.text) : null;
    if (lead?.[1]) statements.set(lead[1], c.text.slice(lead[0].length));
  }
  for (const v of visuals) {
    if (!notions.some((n) => n.id === v.notion)) errors.push(`A visual is for unknown notion ${v.notion}`);
    for (const id of v.chunk_ids)
      if (!chunkIds.has(id)) errors.push(`The ${v.notion} visual cites unknown chunk ${id}`);
    const content = exercises
      .filter((e) => e.notion === v.notion)
      .flatMap((e) => {
        const answerKey = answers[e.id];
        return answerKey ? [{ statement: statements.get(e.id) ?? "", answerKey }] : [];
      });
    const found = exerciseValuesIn(v, content);
    if (found.length > 0)
      errors.push(`The ${v.notion} visual shows ${found.join(", ")}, from its notion's exercises`);
  }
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
