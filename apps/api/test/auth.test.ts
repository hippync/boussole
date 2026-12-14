import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, dropCourse, testEmail } from "../../../test/fixtures.ts";
import { hashToken, newToken } from "../src/auth/crypto.ts";
import { createApp } from "../src/app.ts";
import { invite, post, sessionCookie } from "./helpers.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const app = createApp(appSql);
let course: string;

beforeAll(async () => {
  course = await createCourse(owner);
});
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), appSql.end()]);
});

describe("invitations", () => {
  it("creates the account and opens a session in the invited course", async () => {
    const token = await invite(owner, { email: testEmail(), course });
    const res = await post(app, "/auth/invitations/accept", { token, password: "un-mot-de-passe" });
    expect(res.status).toBe(200);

    const me = await app.request("/me", { headers: { cookie: sessionCookie(res) } });
    expect(await me.json()).toMatchObject({ course_id: course, role: "student" });
  });

  it("works only once", async () => {
    const token = await invite(owner, { email: testEmail(), course });
    await post(app, "/auth/invitations/accept", { token, password: "un-mot-de-passe" });
    const again = await post(app, "/auth/invitations/accept", { token, password: "un-mot-de-passe" });
    expect(again.status).toBe(400);
  });

  it("rejects an expired invitation", async () => {
    const token = newToken();
    await owner`
      INSERT INTO invitations (token_hash, email, course_id, role, expires_at)
      VALUES (${hashToken(token)}, ${testEmail()}, ${course}, 'student', now() - interval '1 minute')`;
    const res = await post(app, "/auth/invitations/accept", { token, password: "un-mot-de-passe" });
    expect(res.status).toBe(400);
  });

  it("rejects a short password", async () => {
    const token = await invite(owner, { email: testEmail(), course });
    const res = await post(app, "/auth/invitations/accept", { token, password: "court" });
    expect(res.status).toBe(400);
  });
});

describe("login and logout", () => {
  const email = testEmail();
  beforeAll(async () => {
    const token = await invite(owner, { email, course });
    await post(app, "/auth/invitations/accept", { token, password: "un-mot-de-passe" });
  });

  it("opens a session with the right password", async () => {
    const res = await post(app, "/auth/login", { email: email.toUpperCase(), password: "un-mot-de-passe" });
    expect(res.status).toBe(200);
    const me = await app.request("/me", { headers: { cookie: sessionCookie(res) } });
    expect(me.status).toBe(200);
  });

  it("rejects a wrong password and an unknown email the same way", async () => {
    const wrong = await post(app, "/auth/login", { email, password: "pas-le-bon-mot" });
    const unknown = await post(app, "/auth/login", { email: testEmail(), password: "un-mot-de-passe" });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it("ends the session on logout", async () => {
    const cookie = sessionCookie(await post(app, "/auth/login", { email, password: "un-mot-de-passe" }));
    await post(app, "/auth/logout", {}, cookie);
    const me = await app.request("/me", { headers: { cookie } });
    expect(me.status).toBe(401);
  });

  it("rejects a request with no session", async () => {
    expect((await app.request("/me")).status).toBe(401);
  });
});

describe("CSRF", () => {
  it("rejects a cross-site form post", async () => {
    const res = await app.request("/auth/login", {
      method: "POST",
      headers: {
        "content-type": "text/plain",
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ email: testEmail(), password: "un-mot-de-passe" }),
    });
    expect(res.status).toBe(403);
  });
});
