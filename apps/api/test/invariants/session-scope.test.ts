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

// The page says whose it is, so a request cannot be recorded for the account another tab opened meanwhile.
it("refuses, on every route behind a session, a page of another account, before anything runs", async () => {
  const cookie = sessionCookie(await post(app, "/auth/login", { email, password: "un-mot-de-passe" }));
  const routes = app.routes.filter((r) => r.method !== "ALL" && !r.path.startsWith("/auth"));
  expect(routes.map((r) => r.path)).toContain("/exercises/:id/attempts");
  for (const { method, path } of routes)
    // noTutor and noQuiz fail when reached.
    for (const user of ["00000000-0000-4000-8000-000000000000", "autre", ""]) {
      const res = await app.request(path.replace(/:\w+/g, "X1"), {
        method,
        headers: { cookie, "content-type": "application/json", "x-boussole-user": user },
        ...(method === "GET" ? {} : { body: JSON.stringify({ text: "Une idée." }) }),
      });
      expect([method, path, user, res.status, await res.json()]).toEqual([
        method,
        path,
        user,
        409,
        { error: "account_changed" },
      ]);
    }
});

it("answers the page of the session's own account, and never signs in with the header alone", async () => {
  const cookie = sessionCookie(await post(app, "/auth/login", { email, password: "un-mot-de-passe" }));
  const { user_id } = (await (await app.request("/me", { headers: { cookie } })).json()) as {
    user_id: string;
  };
  const own = await app.request("/me", { headers: { cookie, "x-boussole-user": user_id } });
  expect(await own.json()).toMatchObject({ user_id, course_id: enrolled });
  expect((await app.request("/me", { headers: { "x-boussole-user": user_id } })).status).toBe(401);
});
