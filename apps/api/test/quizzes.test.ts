// The mastery quiz routes (#81): what is shown, what is refused, how it is graded, saved and turned into a status.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createCourse, dropCourse } from "../../../test/fixtures.ts";
import { createQuiz } from "../../../packages/harness/src/checks/quiz.ts";
import { createApp } from "../src/app.ts";
import { noTutor, post } from "./helpers.ts";
import { appSql, endAll, harness, owner, student } from "./tutoring-fixture.ts";

const quiz = createQuiz({ app: appSql, harness });
const app = createApp(appSql, noTutor, quiz);
const SALT = "cuisine.sel";
const COOKING = "cuisine.cuisson";
/** Unique, so finding it in a reply means the correction got out. */
const WHY = "explication-secrete";

let course: string;
let other: string;

async function addNotion(courseId: string, notion: string, prefix: string) {
  await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions)
              VALUES (${courseId}, ${notion}, 'Notion de test', 'prof', '{}', '{}')`;
  // The correct options are 0, 1 and 2.
  for (const i of [0, 1, 2]) {
    const id = `${prefix}${i + 1}`;
    await owner`INSERT INTO quiz_questions (course_id, id, notion_id, position, text, options)
                VALUES (${courseId}, ${id}, ${notion}, ${i + 1}, ${`Question ${id} ?`}, '{Un,Deux,Trois}')`;
    await owner`INSERT INTO solutions.quiz_answers (course_id, question_id, correct, why)
                VALUES (${courseId}, ${id}, ${i}, ${`${WHY} ${id}`})`;
  }
}

beforeAll(async () => {
  [course, other] = await Promise.all([createCourse(owner), createCourse(owner)]);
  await addNotion(course, SALT, "s");
  await addNotion(course, COOKING, "c");
  await addNotion(other, "autre.notion", "o");
  await addNotion(other, SALT, "x");
});
afterAll(async () => {
  await Promise.all([dropCourse(owner, course), dropCourse(owner, other)]);
  await endAll();
});

type Choice = number | null;
const answers = (...choices: Choice[]) => ({
  answers: choices.map((choice, i) => ({ question_id: `s${i + 1}`, choice })),
});
const RIGHT = answers(0, 1, 2);
const get = async (path: string, cookie = "") => {
  const res = await app.request(path, { headers: { cookie } });
  return { status: res.status, body: (await res.json()) as unknown };
};
const submit = async (cookie: string | undefined, body: unknown, notion = SALT) => {
  const res = await post(app, `/quizzes/${notion}/submissions`, body, cookie);
  return { status: res.status, body: (await res.json()) as unknown };
};
const saved = (user: string) => owner`SELECT * FROM quiz_submissions WHERE user_id = ${user} ORDER BY id`;
const saltStatus = async (cookie: string) => {
  const { body } = await get("/quizzes", cookie);
  return (body as { quizzes: { notion_id: string; status: string }[] }).quizzes.find(
    (q) => q.notion_id === SALT,
  )?.status;
};

describe("reading", () => {
  it("needs a session on every route", async () => {
    const refused = { status: 401, body: { error: "unauthenticated" } };
    expect(await get("/quizzes")).toEqual(refused);
    expect(await get(`/quizzes/${SALT}`)).toEqual(refused);
    expect(await submit(undefined, RIGHT)).toEqual(refused);
  });

  it("gives the questions in order and nothing else, before and after a submission", async () => {
    const { cookie } = await student(app, course);
    const expected = {
      status: 200,
      body: {
        notion_id: SALT,
        questions: ["s1", "s2", "s3"].map((id) => ({
          id,
          text: `Question ${id} ?`,
          options: ["Un", "Deux", "Trois"],
        })),
      },
    };
    expect(await get(`/quizzes/${SALT}`, cookie)).toEqual(expected);
    expect((await submit(cookie, RIGHT)).status).toBe(200);
    expect(await get(`/quizzes/${SALT}`, cookie)).toEqual(expected);
    expect(JSON.stringify(await get("/quizzes", cookie))).not.toContain(WHY);
  });

  it("answers the same 404 for an unknown notion, another course's and a null character", async () => {
    const { cookie, id } = await student(app, course);
    const missing = { status: 404, body: { error: "unknown_notion" } };
    for (const notion of ["cuisine.inconnue", "autre.notion", "%00", `${SALT}%00`]) {
      expect(await get(`/quizzes/${notion}`, cookie)).toEqual(missing);
      expect(await submit(cookie, RIGHT, notion)).toEqual(missing);
    }
    expect(await saved(id)).toHaveLength(0);
  });
});

describe("submitting", () => {
  it("grades each answer, keeps « Je ne sais pas » apart and gives the correction", async () => {
    const { cookie } = await student(app, course);
    expect(await submit(cookie, answers(0, 0, null))).toEqual({
      status: 200,
      body: {
        notion_id: SALT,
        questions: [
          { id: "s1", result: "right", choice: 0, correct: 0, why: `${WHY} s1` },
          { id: "s2", result: "wrong", choice: 0, correct: 1, why: `${WHY} s2` },
          { id: "s3", result: "unknown", choice: null, correct: 2, why: `${WHY} s3` },
        ],
        score: 1,
        total: 3,
        mastered: false,
      },
    });
  });

  it("is mastered only when every question is right, whatever the order of the answers", async () => {
    const { cookie } = await student(app, course);
    expect((await submit(cookie, answers(0, 1, 0))).body).toMatchObject({ score: 2, mastered: false });
    expect((await submit(cookie, { answers: RIGHT.answers.toReversed() })).body).toMatchObject({
      score: 3,
      mastered: true,
    });
  });

  it("saves the date, and what was asked and answered in words", async () => {
    const { cookie, id } = await student(app, course);
    await submit(cookie, answers(0, 0, null));
    const rows = await saved(id);
    expect(rows).toMatchObject([
      {
        course_id: course,
        notion_id: SALT,
        score: 1,
        total: 3,
        mastered: false,
        answers: [
          { question_id: "s1", question: "Question s1 ?", choice: 0, option: "Un", result: "right" },
          { question_id: "s2", question: "Question s2 ?", choice: 0, option: "Un", result: "wrong" },
          { question_id: "s3", question: "Question s3 ?", choice: null, option: null, result: "unknown" },
        ],
      },
    ]);
    expect(Math.abs(Date.now() - (rows[0]?.submitted_at as Date).getTime())).toBeLessThan(60_000);
  });

  const [a1, a2, a3] = RIGHT.answers;
  it.each([
    ["a missing question", [a1, a2]],
    ["no answer at all", []],
    ["an unknown question", [a1, a2, { question_id: "nope", choice: 0 }]],
    ["a question of another notion", [a1, a2, { question_id: "c3", choice: 0 }]],
    ["a question of another course", [a1, a2, { question_id: "o3", choice: 0 }]],
    ["a repeated question", [a1, a2, a2]],
    ["a question too many", [a1, a2, a3, a3]],
    ["an option that does not exist", [a1, a2, { question_id: "s3", choice: 3 }]],
  ])("refuses %s and saves nothing", async (_, list) => {
    const { cookie, id } = await student(app, course);
    expect(await submit(cookie, { answers: list })).toEqual({
      status: 400,
      body: { error: "invalid_answers" },
    });
    expect(await saved(id)).toHaveLength(0);
  });

  it("refuses a body that is not the expected JSON, or too large, and saves nothing", async () => {
    const { cookie, id } = await student(app, course);
    const bad = [
      null,
      [],
      {},
      { answers: "s1" },
      { answers: [a1, a2, null] },
      // Leaving the choice out is not « Je ne sais pas ».
      { answers: [a1, a2, { question_id: "s3" }] },
      ...[-1, 1.5, "0", true].map((choice) => ({ answers: [a1, a2, { question_id: "s3", choice }] })),
      { answers: [a1, a2, { question_id: 3, choice: 0 }] },
    ];
    for (const body of bad)
      expect(await submit(cookie, body)).toEqual({ status: 400, body: { error: "bad_request" } });
    expect(await submit(cookie, { ...RIGHT, more: "a".repeat(20_000) })).toEqual({
      status: 413,
      body: { error: "body_too_large" },
    });
    expect(await saved(id)).toHaveLength(0);
  });

  it("takes the user and the course from the session, never from the body", async () => {
    const { cookie, id } = await student(app, course);
    const victim = await student(app, course);
    const { status } = await submit(cookie, {
      ...RIGHT,
      user_id: victim.id,
      course_id: other,
      role: "prof",
      mastered: false,
    });
    expect(status).toBe(200);
    expect(await saved(id)).toMatchObject([{ course_id: course, mastered: true }]);
    expect(await saved(victim.id)).toHaveLength(0);
  });

  it("gives no correction and saves nothing when the result cannot be saved", async () => {
    const { cookie, id } = await student(app, course);
    // A user who does not exist: the insert itself fails, on the real table.
    const nobody = randomUUID();
    const failing = createApp(appSql, noTutor, {
      ...quiz,
      submit: (submission) => quiz.submit({ ...submission, userId: nobody }),
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post(failing, `/quizzes/${SALT}/submissions`, RIGHT, cookie);
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ table_name: "quiz_submissions" }));
    log.mockRestore();
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("Internal Server Error");
    expect(await saved(id)).toHaveLength(0);
    expect(await saved(nobody)).toHaveLength(0);
  });

  it("saves both of two submissions sent at once", async () => {
    const { cookie, id } = await student(app, course);
    const both = await Promise.all([submit(cookie, RIGHT), submit(cookie, RIGHT)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(await saved(id)).toHaveLength(2);
  });
});

describe("status per notion", () => {
  it("lists every notion of the course, not taken at first", async () => {
    const { cookie } = await student(app, course);
    expect(await get("/quizzes", cookie)).toEqual({
      status: 200,
      body: {
        quizzes: [
          { notion_id: COOKING, status: "not_taken" },
          { notion_id: SALT, status: "not_taken" },
        ],
      },
    });
  });

  it("follows the latest submission both ways, and keeps the first as it was", async () => {
    const { cookie, id } = await student(app, course);
    await submit(cookie, answers(null, null, null));
    expect(await saltStatus(cookie)).toBe("not_mastered");
    const [first] = await saved(id);
    await submit(cookie, RIGHT);
    expect(await saltStatus(cookie)).toBe("mastered");
    await submit(cookie, answers(0, 1, 0));
    expect(await saltStatus(cookie)).toBe("not_mastered");
    const rows = await saved(id);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual(first);
  });

  it("is each student's own, and each notion's own", async () => {
    const [one, two] = [await student(app, course), await student(app, course)];
    await submit(one.cookie, RIGHT);
    expect((await get("/quizzes", one.cookie)).body).toEqual({
      quizzes: [
        { notion_id: COOKING, status: "not_taken" },
        { notion_id: SALT, status: "mastered" },
      ],
    });
    expect(await saltStatus(two.cookie)).toBe("not_taken");
  });

  it("is each course's own, for a student in two courses that share a notion ID", async () => {
    const { cookie, id } = await student(app, course);
    await owner`INSERT INTO enrollments (user_id, course_id, role) VALUES (${id}, ${other}, 'student')`;
    const inOther = async () =>
      (await quiz.statuses({ userId: id, courseId: other })).find((s) => s.notion_id === SALT)?.status;
    await submit(cookie, RIGHT);
    expect(await inOther()).toBe("not_taken");
    const answers = ["x1", "x2", "x3"].map((questionId) => ({ questionId, choice: null }));
    const result = await quiz.submit({ userId: id, courseId: other, notionId: SALT, answers });
    expect(result).toMatchObject({ ok: true });
    expect(await inOther()).toBe("not_mastered");
    expect(await saltStatus(cookie)).toBe("mastered");
  });
});
