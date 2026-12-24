// The course reading routes (#80): what the notion and exercise screens show. Reading changes nothing. Everything
// comes from the app role, except the unlocked hints, which the harness reads. `perso` content has no owner yet, so
// it is never returned.
import type { CourseView, ExerciseView, NotionView, Passage } from "@boussole/api-types";
import type { Sql } from "@boussole/db";
import { Hono } from "hono";
import type { Tutor } from "../../../../packages/harness/src/turn/index.ts";
import { visibleTexts } from "../../../../packages/harness/src/turn/match.ts";
import type { AppEnv } from "../auth/session.ts";

/** Order of passages in a database loaded before they had a position (migration 0010). */
const PASSAGE_TYPES = [
  "definition",
  "mechanism",
  "background",
  "summary",
  "contrast",
  "example",
  "rationale",
  "procedure",
];

export function courseRoutes(sql: Sql, tutor: Tutor) {
  const visible = sql`source IN ('prof', 'hors_cours')`;
  /** The exercises a student can open, in order: without a statement they can see, there is nothing to answer. */
  const exercisesOf = async (courseId: string) => {
    const [{ statements }, rows] = await Promise.all([
      visibleTexts(sql, courseId),
      sql<{ id: string; notion_id: string }[]>`
        SELECT id, notion_id FROM exercises WHERE course_id = ${courseId} AND ${visible} ORDER BY length(id), id`,
    ]);
    return rows.filter((e) => statements.has(e.id));
  };
  return new Hono<AppEnv>()
    .get("/course", async (c) => {
      const { courseId } = c.get("session");
      const [course] = await sql<{ title: string }[]>`SELECT title FROM courses WHERE id = ${courseId}`;
      const notions = await sql<Omit<CourseView["notions"][number], "exercise_count">[]>`
        SELECT id, title, prerequisites FROM notions WHERE course_id = ${courseId} AND ${visible}
        ORDER BY position, id`;
      const exercises = await exercisesOf(courseId);
      const ids = new Set(notions.map((n) => n.id));
      return c.json<CourseView>({
        title: course?.title ?? "",
        notions: notions.map((n) => ({
          ...n,
          prerequisites: n.prerequisites.filter((p) => ids.has(p)),
          exercise_count: exercises.filter((e) => e.notion_id === n.id).length,
        })),
      });
    })
    .get("/notions/:id", async (c) => {
      const { courseId } = c.get("session");
      const id = readableId(c.req.param("id"));
      const [notion] = await sql<Pick<NotionView, "id" | "title" | "source">[]>`
        SELECT id, title, source FROM notions WHERE course_id = ${courseId} AND id = ${id} AND ${visible}`;
      if (!notion) return c.json({ error: "unknown_notion" }, 404);
      const [passages, visuals, exercises] = await Promise.all([
        sql<Passage[]>`
          SELECT id, type, source, text FROM chunks
          WHERE course_id = ${courseId} AND notion_id = ${id} AND ${visible} AND type NOT IN ('pitfall', 'exercise')
          ORDER BY position, array_position(${PASSAGE_TYPES}::text[], type), length(id), id`,
        sql<{ visual: NotionView["visuals"][number] }[]>`
          SELECT visual FROM notion_visuals
          WHERE course_id = ${courseId} AND notion_id = ${id} AND min_hint_level = 0 ORDER BY position`,
        exercisesOf(courseId),
      ]);
      return c.json<NotionView>({
        ...notion,
        passages,
        visuals: visuals.map((v) => v.visual),
        exercises: exercises.filter((e) => e.notion_id === id).map((e) => e.id),
      });
    })
    .get("/exercises/:id", async (c) => {
      const { userId, courseId } = c.get("session");
      const id = readableId(c.req.param("id"));
      const [row] = await sql<{ notion_id: string; title: string }[]>`
        SELECT n.id AS notion_id, n.title FROM exercises e
        JOIN notions n ON n.course_id = e.course_id AND n.id = e.notion_id
        WHERE e.course_id = ${courseId} AND e.id = ${id} AND e.${visible} AND n.${visible}`;
      const statement = row && (await visibleTexts(sql, courseId)).statements.get(id);
      if (!row || statement === undefined) return c.json({ error: "unknown_exercise" }, 404);
      return c.json<ExerciseView>({
        id,
        notion: { id: row.notion_id, title: row.title },
        statement,
        ...(await tutor.ladder({ userId, courseId, exerciseId: id })),
      });
    });
}

/** Postgres refuses a null character in a text: no ID has one, and an empty ID finds nothing. */
function readableId(id: string): string {
  return id.includes("\0") ? "" : id;
}
