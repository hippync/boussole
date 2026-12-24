// Invariants of every GET route (CLAUDE.md §2, #80): a session, no hidden content, nothing changed by reading.
// Routes are listed from the app, so a new one is covered without touching this test.
import { afterAll, beforeAll, expect, it } from "vitest";
import { createCourse, dropCourse } from "../../../../test/fixtures.ts";
import { createQuiz } from "../../../../packages/harness/src/checks/quiz.ts";
import {
  api,
  appSql,
  endAll,
  FEEDBACK,
  harness,
  hint,
  owner,
  SECRETS,
  setState,
  student,
  tutoringCourse,
  X4_SET,
} from "../tutoring-fixture.ts";

const EXERCISES = ["X1", "X2", "X3", "X4"];
const NOTIONS = EXERCISES.map((x) => `notion-${x}`);
const PRIVATE = "texte-perso-temoin";
const PITFALL = "idee-fausse-temoin";
const WHY = "explication-du-quiz-temoin";
const LATER = "visuel-verrouille-temoin";

const model = { calls: 0 };
const a = api({
  quiz: createQuiz({ app: appSql, harness }),
  embed: () => {
    model.calls++;
    return Promise.reject(new Error("Reading must not embed"));
  },
});
const paths = () =>
  [
    ...new Set(
      a.app.routes.filter((r) => r.method === "GET" && !r.path.startsWith("/auth")).map((r) => r.path),
    ),
  ].flatMap((path) =>
    /:\w+/.test(path) ? [...EXERCISES, ...NOTIONS].map((id) => path.replace(/:\w+/, id)) : [path],
  );

let course: string;
let drop: () => Promise<void>;
beforeAll(async () => {
  ({ course, drop } = await tutoringCourse());
  await owner`UPDATE notions SET misconceptions = '{m1}', visual = 'gauge' WHERE course_id = ${course}`;
  await owner`UPDATE misconceptions SET label = ${PITFALL} WHERE course_id = ${course}`;
  for (const [id, type, source, text] of [
    ["perso", "definition", "perso", PRIVATE],
    ["pitfall", "pitfall", "prof", PITFALL],
  ] as const)
    await owner`INSERT INTO chunks (course_id, id, notion_id, type, source, section, misconception_id, text, embedding)
                SELECT course_id, ${id}, notion_id, ${type}, ${source}, section, 'm1', ${text}, embedding
                FROM chunks WHERE course_id = ${course} AND id = 'X1/definition'`;
  await owner`INSERT INTO notion_visuals (course_id, notion_id, position, template, min_hint_level, chunk_ids, visual)
              VALUES (${course}, 'notion-X1', 1, 'gauge', 1, '{X1/definition}', ${owner.json({ title: LATER })})`;
  await owner`INSERT INTO quiz_questions (course_id, id, notion_id, position, text, options)
              VALUES (${course}, 'q1', 'notion-X1', 1, 'Une question ?', '{Oui,Non}')`;
  await owner`INSERT INTO solutions.quiz_answers (course_id, question_id, correct, why)
              VALUES (${course}, 'q1', 1, ${WHY})`;
});
afterAll(async () => {
  await drop();
  await endAll();
});

const read = (path: string, headers: Record<string, string>) =>
  Promise.resolve(a.app.request(path, { headers }));

it("covers the reading routes", () => {
  expect(paths()).toEqual(
    expect.arrayContaining([
      "/course",
      "/notions/notion-X1",
      "/exercises/X1",
      "/quizzes",
      "/quizzes/notion-X1",
    ]),
  );
});

it("no GET route works without a session", async () => {
  for (const headers of [{}, { cookie: "boussole_session=faux" }] as Record<string, string>[])
    for (const path of paths()) {
      const res = await read(path, headers);
      expect([path, res.status, await res.json()]).toEqual([path, 401, { error: "unauthenticated" }]);
    }
});

it("no GET route returns hidden content, at any hint level", async () => {
  const hidden = [
    ...Object.values(SECRETS),
    ...X4_SET,
    FEEDBACK,
    "modele execute",
    PRIVATE,
    PITFALL,
    LATER,
    WHY,
    '"correct"',
    "check_type",
    "per_item",
    "rubric",
    "misconception",
    '"m1"',
    "leak_score",
  ];
  for (const level of [0, 1, 2, 3]) {
    const s = await student(a.app, course);
    for (const x of EXERCISES) await setState(s.id, course, x, { hint_level: level, checks_used: level });
    for (const path of paths()) {
      const res = await read(path, { cookie: s.cookie });
      expect([200, 404], path).toContain(res.status);
      const raw = await res.text();
      for (const text of hidden) expect(raw, path).not.toContain(text);
      for (const x of EXERCISES)
        for (const l of [1, 2, 3])
          expect(raw.includes(hint(x, l)), `${path} level ${level}, hint ${x} ${l}`).toBe(
            path === `/exercises/${x}` && l <= level,
          );
    }
  }
});

it("reading changes nothing: no hint state, no trace, no quiz result, no model call", async () => {
  const fresh = await student(a.app, course);
  const started = await student(a.app, course);
  // The next hint is due: real wrong attempts, checks left, and the delay passed long ago.
  await owner`INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level, attempts, checks_used, last_hint_at, updated_at)
              VALUES (${started.id}, ${course}, 'X1', 1, 5, 1, now() - interval '9 days', now() - interval '9 days')`;
  const rows = async () => ({
    states: await owner`SELECT * FROM hint_state WHERE course_id = ${course} ORDER BY user_id, exercise_id`,
    traces: await owner`SELECT * FROM traces WHERE course_id = ${course} ORDER BY id`,
    results: await owner`SELECT * FROM quiz_submissions WHERE course_id = ${course} ORDER BY id`,
  });
  const before = await rows();
  const bodies = async (cookie: string) =>
    Promise.all(paths().map(async (path) => (await read(path, { cookie })).text()));
  const first = await bodies(started.cookie);
  await bodies(fresh.cookie);
  expect(await bodies(started.cookie)).toEqual(first);
  const due = first[paths().indexOf("/exercises/X1")] ?? "";
  expect(JSON.parse(due)).toMatchObject({ hint_level: 1, hints: [{ level: 1, body: hint("X1", 1) }] });
  expect(due).not.toContain(hint("X1", 2));

  expect(await rows()).toEqual(before);
  expect([a.model.sent, a.judge.sent, model.calls]).toEqual([[], [], 0]);
});

it("ignores a course or a user sent in the query or headers", async () => {
  const other = await createCourse(owner);
  try {
    const s = await student(a.app, other);
    const res = await read(`/course?course_id=${course}`, { cookie: s.cookie, "x-course-id": course });
    expect(await res.json()).toEqual({ title: "Cours de test", notions: [] });
    for (const path of ["/notions/notion-X1", "/exercises/X1"])
      expect((await read(`${path}?course_id=${course}`, { cookie: s.cookie })).status).toBe(404);
  } finally {
    await dropCourse(owner, other);
  }
});
