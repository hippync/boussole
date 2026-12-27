// A forgotten password: the link made by the owner, and what it changes (docs/SECURITY.md).
import { connect, env, type Sql } from "@boussole/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createCourse, dropCourse, testEmail } from "../../../test/fixtures.ts";
import { hashToken, newToken } from "../src/auth/crypto.ts";
import { createApp } from "../src/app.ts";
import { invite, noQuiz, noTutor, post, resetLink, sessionCookie } from "./helpers.ts";

/** What the server does, in order: a password hashed, a transaction opened, a statement sent. */
const work = vi.hoisted(() => [] as string[]);
vi.mock("../src/auth/crypto.ts", async (original) => {
  const real = await original<typeof import("../src/auth/crypto.ts")>();
  const hashPassword = async (password: string) => {
    const hash = await real.hashPassword(password);
    work.push("hash");
    return hash;
  };
  return { ...real, hashPassword };
});

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const app = createApp(appSql, noTutor, noQuiz);
const RESET = "/auth/password-reset";
const OLD = "un-mot-de-passe";
const NEW = "un-autre-mot-de-passe";
let course: string;
let email: string;
let cookie: string;

/** A new account, signed in. */
async function account(inCourse = course): Promise<{ email: string; cookie: string }> {
  const email = testEmail();
  const token = await invite(owner, { email, course: inCourse });
  const res = await post(app, "/auth/invitations/accept", { token, password: OLD });
  return { email, cookie: sessionCookie(res) };
}
const signIn = (password: string, of = email) => post(app, "/auth/login", { email: of, password });
const me = async (cookie: string) => (await app.request("/me", { headers: { cookie } })).status;
const refusal = async (res: Response) => [res.status, await res.json(), res.headers.get("set-cookie")];
const REFUSED = [400, { error: "invalid_reset" }, null];

/** The app role's client, which notes its work. `atCommit` runs once every statement of a transaction has passed. */
function watchedSql(atCommit = () => {}): Sql {
  const noted = <T extends object>(sql: T): T =>
    new Proxy(sql, {
      apply: (target, self, args) => {
        work.push("statement");
        return Reflect.apply(target as never, self, args) as unknown;
      },
      get: (target, key) => {
        if (key !== "begin") return Reflect.get(target, key) as unknown;
        return (run: (tx: object) => Promise<unknown>) => {
          work.push("begin");
          return appSql.begin(async (tx) => {
            const result = await run(noted(tx));
            atCommit();
            return result;
          });
        };
      },
    });
  return noted(appSql);
}

beforeAll(async () => void (course = await createCourse(owner)));
beforeEach(async () => void ({ email, cookie } = await account()));
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), appSql.end()]);
});

describe("a good link", () => {
  it("changes the password and signs in with the same account", async () => {
    const res = await post(app, RESET, { token: await resetLink(owner, email), password: NEW });
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    const { user_id } = (await (
      await app.request("/me", { headers: { cookie: sessionCookie(res) } })
    ).json()) as { user_id: string };
    expect(await owner`SELECT email FROM users WHERE id = ${user_id}`).toEqual([{ email }]);
    expect((await signIn(OLD)).status).toBe(401);
    expect((await signIn(NEW)).status).toBe(200);
  });

  it("closes every older session of the account, and no other", async () => {
    const second = sessionCookie(await signIn(OLD));
    const other = await account();
    expect(await Promise.all([cookie, second, other.cookie].map(me))).toEqual([200, 200, 200]);
    await post(app, RESET, { token: await resetLink(owner, email), password: NEW });
    expect(await Promise.all([cookie, second, other.cookie].map(me))).toEqual([401, 401, 200]);
    expect((await signIn(OLD, other.email)).status).toBe(200);
  });

  it("survives a password that is too short or empty", async () => {
    const token = await resetLink(owner, email);
    expect(await refusal(await post(app, RESET, { token, password: "court" }))).toEqual([
      400,
      { error: "weak_password" },
      null,
    ]);
    expect((await post(app, RESET, { token, password: "" })).status).toBe(400);
    expect((await post(app, RESET, { token, password: NEW })).status).toBe(200);
  });

  it("gives one new password when it is used ten times at once", async () => {
    const token = await resetLink(owner, email);
    const passwords = Array.from({ length: 10 }, (_, i) => `mot-de-passe-${i}`);
    const replies = await Promise.all(passwords.map((password) => post(app, RESET, { token, password })));
    const won = replies.flatMap((r, i) => (r.status === 200 ? [i] : []));
    expect(won).toHaveLength(1);
    for (const [i, reply] of replies.entries())
      if (i !== won[0]) expect(await refusal(reply)).toEqual(REFUSED);
    const signedIn = await Promise.all(passwords.map(async (p) => (await signIn(p)).status));
    expect(signedIn).toEqual(passwords.map((_, i) => (i === won[0] ? 200 : 401)));
  });

  it("changes nothing when a later step fails, and still works afterwards", async () => {
    const token = await resetLink(owner, email);
    const [user] = await owner<{ id: string }[]>`SELECT id FROM users WHERE email = ${email}`;
    if (!user) throw new Error("No user");
    // No course: nowhere to open a session. Its sessions go with the enrollment.
    await owner`DELETE FROM enrollments WHERE user_id = ${user.id}`;
    expect(await refusal(await post(app, RESET, { token, password: NEW }))).toEqual([
      409,
      { error: "no_single_course" },
      null,
    ]);
    await owner`INSERT INTO enrollments (user_id, course_id, role) VALUES (${user.id}, ${course}, 'student')`;
    expect((await signIn(OLD)).status).toBe(200);
    expect((await signIn(NEW)).status).toBe(401);
    expect((await post(app, RESET, { token, password: NEW })).status).toBe(200);
  });

  it("sends no session and changes nothing when the commit fails", async () => {
    const token = await resetLink(owner, email);
    const failing = createApp(
      watchedSql(() => {
        throw new Error("The commit failed");
      }),
      noTutor,
      noQuiz,
    );
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post(failing, RESET, { token, password: NEW });
    logged.mockRestore();
    expect([res.status, res.headers.get("set-cookie")]).toEqual([500, null]);
    expect(await me(cookie)).toBe(200);
    expect((await signIn(OLD)).status).toBe(200);
    expect((await signIn(NEW)).status).toBe(401);
    expect((await post(app, RESET, { token, password: NEW })).status).toBe(200);
  });

  it("ignores any account, course or role in the body", async () => {
    const [other, course2] = [await account(), await createCourse(owner)];
    const res = await post(app, RESET, {
      token: await resetLink(owner, email),
      password: NEW,
      email: other.email,
      course_id: course2,
      role: "prof",
    });
    const mine = await app.request("/me", { headers: { cookie: sessionCookie(res) } });
    expect(await mine.json()).toMatchObject({ course_id: course, role: "student" });
    expect((await signIn(OLD, other.email)).status).toBe(200);
    await dropCourse(owner, course2);
  });
});

describe("a link that no longer works", () => {
  it("is refused the same way, used, expired, replaced or unknown", async () => {
    const used = await resetLink(owner, email);
    await post(app, RESET, { token: used, password: NEW });
    const replaced = await resetLink(owner, email);
    const latest = await resetLink(owner, email);
    const expired = await resetLink(owner, (await account()).email, "-1 second");
    for (const token of [used, replaced, expired, newToken(), "é"])
      expect(await refusal(await post(app, RESET, { token, password: "troisieme-mot" }))).toEqual(REFUSED);
    expect((await signIn(NEW)).status).toBe(200);
    expect((await post(app, RESET, { token: latest, password: "troisieme-mot" })).status).toBe(200);
  });

  it("says nothing about the link when the password is too short", async () => {
    const res = await post(app, RESET, { token: newToken(), password: "court" });
    expect(await res.json()).toEqual({ error: "weak_password" });
  });

  // The slow part, the hash, comes first whatever the link: no clock needed to see that no refusal is quicker.
  it("is refused after the same work, whatever the reason", async () => {
    const used = await resetLink(owner, email);
    await post(app, RESET, { token: used, password: NEW });
    const replaced = await resetLink(owner, email);
    await resetLink(owner, email);
    const expired = await resetLink(owner, (await account()).email, "-1 second");
    const watched = createApp(watchedSql(), noTutor, noQuiz);
    for (const [reason, token] of Object.entries({ used, replaced, expired, unknown: newToken() })) {
      work.length = 0;
      expect(await refusal(await post(watched, RESET, { token, password: NEW }))).toEqual(REFUSED);
      expect([reason, ...work]).toEqual([reason, "hash", "begin", "statement"]);
    }
  });
});

describe("a sign-in with the old password during a reset", () => {
  it("opens no session once the password has changed", async () => {
    let done!: () => void;
    let locked!: () => void;
    const finish = new Promise<void>((resolve) => (done = resolve));
    const ready = new Promise<void>((resolve) => (locked = resolve));
    // Stands for the reset: the password is changed, and not committed yet.
    const reset = owner.begin(async (tx) => {
      await tx`UPDATE users SET password_hash = 'x' WHERE email = ${email}`;
      locked();
      await finish;
    });
    await ready;
    const reply = signIn(OLD);
    // It has read the old hash and waits for the row.
    await waitsForLock();
    done();
    await reset;
    expect(await refusal(await reply)).toEqual([401, { error: "invalid_credentials" }, null]);
  });

  it("is closed by the reset when its session was saved just before", async () => {
    const token = await resetLink(owner, email);
    let done!: () => void;
    let locked!: () => void;
    const finish = new Promise<void>((resolve) => (done = resolve));
    const ready = new Promise<void>((resolve) => (locked = resolve));
    const late = newToken();
    // Stands for the sign-in: its session is saved, and not committed yet.
    const login = owner.begin(async (tx) => {
      await tx`
        INSERT INTO sessions (token_hash, user_id, course_id, expires_at)
        SELECT ${hashToken(late)}, id, ${course}, now() + interval '1 day' FROM users WHERE email = ${email}
        FOR SHARE`;
      locked();
      await finish;
    });
    await ready;
    const reply = post(app, RESET, { token, password: NEW });
    await waitsForLock();
    done();
    await login;
    expect((await reply).status).toBe(200);
    expect(await me(`boussole_session=${late}`)).toBe(401);
  });
});

/** Until a statement of the app role on this database waits for a lock. */
async function waitsForLock(): Promise<void> {
  for (const end = Date.now() + 5000; Date.now() < end;) {
    const [row] = await owner<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND usename = 'boussole_app' AND wait_event_type = 'Lock'`;
    if (row?.n) return;
  }
  throw new Error("The sign-in did not wait for the reset");
}
