// The course reading routes (#80): exact JSON, reading order and the 404 cases. Invented content.
import { randomUUID } from "node:crypto";
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, dropCourse } from "../../../test/fixtures.ts";
import { api, axis, endAll, setState, student } from "./tutoring-fixture.ts";

const owner = connect(env("DATABASE_URL"));
const { app } = api();
let course: string;
let other: string;
let user: { cookie: string; id: string };

const OVEN = "cuisine.four";
const DOUGH = "cuisine.pate";
const PRIVATE = "cuisine.perso";
const gauge = (title: string, min_hint_level: number) => ({
  template: "gauge",
  notion: OVEN,
  title,
  min_hint_level,
  chunk_ids: [`${OVEN}/definition-1`],
  limit: 90,
  unit: "degrés",
  segments: [{ id: "a", label: "Air", value: 40, removable: true }],
});

async function notion(id: string, position: number, source: string, prerequisites: string[]) {
  await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions, position)
              VALUES (${course}, ${id}, ${`Titre ${id}`}, ${source}, ${prerequisites}, '{}', ${position})`;
}
async function exercise(id: string, notionId: string, source = "prof") {
  await owner`INSERT INTO exercises (course_id, id, notion_id, check_type, misconceptions, max_checks, source)
              VALUES (${course}, ${id}, ${notionId}, 'exact', '{}', 3, ${source})`;
  for (const level of [1, 2, 3])
    await owner`INSERT INTO solutions.written_hints (course_id, exercise_id, level, body)
                VALUES (${course}, ${id}, ${level}, ${`indice ${id} ${level}`})`;
}
let next = 0;
async function chunk(notionId: string, name: string, text: string, source = "hors_cours") {
  await owner`INSERT INTO chunks (course_id, id, notion_id, type, source, section, text, embedding, position)
              VALUES (${course}, ${`${notionId}/${name}`}, ${notionId}, ${name.replace(/-\d+$/, "")}, ${source},
                      'Section', ${text}, ${`[${axis(1).join(",")}]`}::vector, ${++next})`;
}

/** The same notion, exercise, passage and visual IDs in another course: a query that forgets the course returns both. */
async function copyInto(target: string) {
  await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions, position)
              SELECT ${target}, id, 'Ailleurs', source, prerequisites, misconceptions, position
              FROM notions WHERE course_id = ${course}`;
  await owner`INSERT INTO exercises (course_id, id, notion_id, check_type, misconceptions, max_checks, source)
              SELECT ${target}, id, notion_id, check_type, misconceptions, 9, source
              FROM exercises WHERE course_id = ${course}`;
  await owner`INSERT INTO chunks (course_id, id, notion_id, type, source, section, text, embedding, position)
              SELECT ${target}, id, notion_id, type, source, section, text || ' (ailleurs)', embedding, position
              FROM chunks WHERE course_id = ${course}`;
  await owner`INSERT INTO notion_visuals (course_id, notion_id, position, template, min_hint_level, chunk_ids, visual)
              SELECT ${target}, notion_id, position, template, min_hint_level, chunk_ids, visual
              FROM notion_visuals WHERE course_id = ${course}`;
}

beforeAll(async () => {
  [course, other] = await Promise.all([createCourse(owner), createCourse(owner)]);
  // IDs in the opposite order of the positions, so an order by ID fails.
  await notion(DOUGH, 1, "prof", []);
  await notion(PRIVATE, 2, "perso", []);
  await notion(OVEN, 3, "hors_cours", [DOUGH, PRIVATE]);
  await exercise("F10", OVEN);
  await exercise("F2", OVEN);
  await exercise("F3", OVEN, "perso");
  await exercise("P1", PRIVATE);
  // Cannot be opened: no statement, or one the student may not see.
  await exercise("F4", OVEN);
  await exercise("F5", OVEN);
  await chunk(OVEN, "mechanism-1", "D'abord **l'air**.");
  await chunk(OVEN, "definition-10", "Puis le four.");
  await chunk(OVEN, "definition-2", "Et sa porte.", "prof");
  await chunk(OVEN, "summary-1", "Une note privée.", "perso");
  await chunk(OVEN, "pitfall-1", "Une idée fausse.");
  await chunk(OVEN, "exercise-1", "**F2 (notion 3).** Pourquoi préchauffer ?\n\n- a) ...");
  await chunk(OVEN, "exercise-2", "**F10 (notion 3).** Pourquoi fermer la porte ?");
  await chunk(OVEN, "exercise-3", "**F3 (notion 3).** Énoncé privé", "perso");
  await chunk(OVEN, "exercise-4", "**F5 (notion 3).** Énoncé privé", "perso");
  await chunk(PRIVATE, "exercise-1", "**P1 (notion 2).** Énoncé d'une notion privée");
  for (const [position, v] of [gauge("CHALEUR", 0), gauge("PLUS TARD", 2)].entries())
    await owner`INSERT INTO notion_visuals (course_id, notion_id, position, template, min_hint_level, chunk_ids, visual)
                VALUES (${course}, ${OVEN}, ${position + 1}, 'gauge', ${v.min_hint_level}, ${v.chunk_ids},
                        ${owner.json(v)})`;
  await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions)
              VALUES (${other}, 'autre.notion', 'Ailleurs', 'prof', '{}', '{}')`;
  await owner`INSERT INTO exercises (course_id, id, notion_id, check_type, misconceptions, max_checks, source)
              VALUES (${other}, 'Z1', 'autre.notion', 'exact', '{}', 3, 'prof')`;
  await copyInto(other);
  user = await student(app, course);
});
afterAll(async () => {
  await Promise.all([dropCourse(owner, course), dropCourse(owner, other)]);
  await owner.end();
  await endAll();
});

const get = async (path: string, cookie = user.cookie) => {
  const res = await app.request(path, { headers: { cookie } });
  return { status: res.status, body: (await res.json()) as unknown };
};

it("GET /course lists the visible notions in course order", async () => {
  expect(await get("/course")).toEqual({
    status: 200,
    body: {
      title: "Cours de test",
      notions: [
        { id: DOUGH, title: `Titre ${DOUGH}`, prerequisites: [], exercise_count: 0 },
        { id: OVEN, title: `Titre ${OVEN}`, prerequisites: [DOUGH], exercise_count: 2 },
      ],
    },
  });
});

describe("GET /notions/:id", () => {
  const passage = (name: string, text: string, source = "hors_cours") => ({
    id: `${OVEN}/${name}`,
    type: name.replace(/-\d+$/, ""),
    source,
    text,
  });
  const mechanism = passage("mechanism-1", "D'abord **l'air**.");
  const ten = passage("definition-10", "Puis le four.");
  const two = passage("definition-2", "Et sa porte.", "prof");

  it("gives the passages in reading order, level 0 visuals and exercise IDs", async () => {
    expect(await get(`/notions/${OVEN}`)).toEqual({
      status: 200,
      body: {
        id: OVEN,
        title: `Titre ${OVEN}`,
        source: "hors_cours",
        passages: [mechanism, ten, two],
        visuals: [gauge("CHALEUR", 0)],
        exercises: ["F2", "F10"],
      },
    });
  });

  it("gives empty lists for a notion with nothing yet", async () => {
    expect(await get(`/notions/${DOUGH}`)).toMatchObject({
      status: 200,
      body: { passages: [], visuals: [], exercises: [] },
    });
  });

  it("orders by passage type then number in a database loaded before positions existed", async () => {
    const before = await owner<{ id: string; position: number }[]>`
      SELECT id, position FROM chunks WHERE course_id = ${course}`;
    await owner`UPDATE chunks SET position = NULL WHERE course_id = ${course}`;
    try {
      expect(await get(`/notions/${OVEN}`)).toMatchObject({ body: { passages: [two, ten, mechanism] } });
    } finally {
      for (const { id, position } of before)
        await owner`UPDATE chunks SET position = ${position} WHERE course_id = ${course} AND id = ${id}`;
    }
  });
});

describe("GET /exercises/:id", () => {
  const exerciseBody = (state: object) => ({
    status: 200,
    body: {
      id: "F2",
      notion: { id: OVEN, title: `Titre ${OVEN}` },
      statement: "Pourquoi préchauffer ?\n\n- a) ...",
      max_checks: 3,
      ...state,
    },
  });

  it("starts at level 0 with every check left and no hint", async () => {
    expect(await get("/exercises/F2")).toEqual(exerciseBody({ hint_level: 0, checks_left: 3, hints: [] }));
  });

  it("gives this student's unlocked hints again after a reload", async () => {
    const mine = await student(app, course);
    await setState(mine.id, course, "F2", { hint_level: 2, checks_used: 2 });
    const expected = exerciseBody({
      hint_level: 2,
      checks_left: 1,
      hints: [
        { level: 1, body: "indice F2 1" },
        { level: 2, body: "indice F2 2" },
      ],
    });
    expect(await get("/exercises/F2", mine.cookie)).toEqual(expected);
    expect(await get("/exercises/F2", mine.cookie)).toEqual(expected);
  });
});

const ODD = [
  "inconnu",
  "a%00b",
  "%00",
  "a%2Fb",
  "%E0%A4%A",
  "%FF",
  "'%20OR%201=1--",
  "%F0%9F%8D%9E",
  "x".repeat(5000),
  randomUUID(),
];
it.each([
  ["notions", "unknown_notion", ["autre.notion", PRIVATE, "F2", ...ODD]],
  ["exercises", "unknown_exercise", ["Z1", "F3", "F4", "F5", "P1", OVEN, "f2", ...ODD]],
])("GET /%s gives one same 404 for every ID that is not the student's to read", async (path, error, ids) => {
  for (const id of ids) expect(await get(`/${path}/${id}`)).toEqual({ status: 404, body: { error } });
});
