// Invariant: course_id and role come from the session, never from the request (CLAUDE.md, docs/SECURITY.md).
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createCourse, dropCourse, testEmail } from "../../../../test/fixtures.ts";
import { createApp } from "../../src/app.ts";
import { invite, noQuiz, noTutor, post, sessionCookie } from "../helpers.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const app = createApp(appSql, noTutor, noQuiz);
let enrolled: string;
let other: string;
const email = testEmail();

beforeAll(async () => {
  [enrolled, other] = await Promise.all([createCourse(owner), createCourse(owner)]);
  const token = await invite(owner, { email, course: enrolled });
  await post(app, "/auth/invitations/accept", { token, password: "un-mot-de-passe" });
});
afterAll(async () => {
  await Promise.all([dropCourse(owner, enrolled), dropCourse(owner, other)]);
  await Promise.all([owner.end(), appSql.end()]);
});

it("ignores course_id and role sent with an invitation", async () => {
  const token = await invite(owner, { email: testEmail(), course: enrolled });
  const res = await post(app, "/auth/invitations/accept", {
    token,
    password: "un-mot-de-passe",
    course_id: other,
    role: "prof",
  });
  const me = await app.request("/me", { headers: { cookie: sessionCookie(res) } });
  expect(await me.json()).toMatchObject({ course_id: enrolled, role: "student" });
});

it("ignores course_id and role sent in the login body", async () => {
  const res = await post(app, "/auth/login", {
    email,
    password: "un-mot-de-passe",
    course_id: other,
    role: "prof",
  });
  const me = await app.request("/me", { headers: { cookie: sessionCookie(res) } });
  expect(await me.json()).toMatchObject({ course_id: enrolled, role: "student" });
});

it("ignores course_id and role sent in the query or headers", async () => {
  const cookie = sessionCookie(await post(app, "/auth/login", { email, password: "un-mot-de-passe" }));
  const me = await app.request(`/me?course_id=${other}&role=prof`, {
    headers: { cookie, "x-course-id": other, "x-role": "prof" },
  });
  expect(await me.json()).toMatchObject({ course_id: enrolled, role: "student" });
});
