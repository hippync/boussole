import type { Sql, TransactionSql } from "@boussole/db";
import { Hono } from "hono";
import { hashPassword, hashToken, verifyPassword } from "./crypto.ts";
import { type AppEnv, endSession, openSession, sendSession } from "./session.ts";

const MIN_PASSWORD_LENGTH = 10;
// Checked when the email is unknown, so login takes as long as with a wrong password.
const unknownUserHash: Promise<string> = hashPassword("unknown-user");

/** Invited accounts only: an invitation names the email, course and role; the student only picks a password. */
export function authRoutes(sql: Sql) {
  return new Hono<AppEnv>()
    .post("/invitations/accept", async (c) => {
      const body = await readStrings(c.req.raw, ["token", "password"]);
      if (!body) return c.json({ error: "bad_request" }, 400);
      if (body.password.length < MIN_PASSWORD_LENGTH) return c.json({ error: "weak_password" }, 400);
      const passwordHash = await hashPassword(body.password);

      const result = await sql.begin(async (tx) => {
        const [inv] = await tx<{ email: string; course_id: string; role: string }[]>`
          SELECT email, course_id, role FROM invitations
          WHERE token_hash = ${hashToken(body.token)} AND accepted_at IS NULL AND expires_at > now()
          FOR UPDATE`;
        if (!inv) return { error: "invalid_invitation" } as const;
        const [taken] = await tx`SELECT 1 FROM users WHERE email = ${inv.email}`;
        if (taken) return { error: "account_exists" } as const;
        const [user] = await tx<{ id: string }[]>`
          INSERT INTO users (email, password_hash) VALUES (${inv.email}, ${passwordHash}) RETURNING id`;
        if (!user) throw new Error("User insert returned no row.");
        await tx`INSERT INTO enrollments (user_id, course_id, role) VALUES (${user.id}, ${inv.course_id}, ${inv.role})`;
        await tx`UPDATE invitations SET accepted_at = now() WHERE token_hash = ${hashToken(body.token)}`;
        return { userId: user.id, courseId: inv.course_id };
      });

      if ("error" in result)
        return c.json({ error: result.error }, result.error === "account_exists" ? 409 : 400);
      const session = await openSession(sql, { ...result, passwordHash });
      if (session) sendSession(c, session);
      return c.json({ ok: true });
    })
    .post("/password-reset", async (c) => {
      // A link made by the owner (`pnpm reset-password`). Used, expired, replaced and unknown links get the same reply,
      // after the same work.
      const body = await readStrings(c.req.raw, ["token", "password"]);
      if (!body) return c.json({ error: "bad_request" }, 400);
      if (body.password.length < MIN_PASSWORD_LENGTH) return c.json({ error: "weak_password" }, 400);
      const passwordHash = await hashPassword(body.password);

      const session = await sql
        .begin(async (tx) => {
          // Of two uses at once, the second waits here, then finds no link.
          const [link] = await tx<{ user_id: string }[]>`
            DELETE FROM password_resets
            WHERE token_hash = ${hashToken(body.token)} AND expires_at > now() RETURNING user_id`;
          if (!link) return null;
          const userId = link.user_id;
          const courseId = await onlyCourse(tx, userId);
          if (courseId === null) throw new NoSingleCourse();
          // Before the sessions: a sign-in under way with the old password waits for this row, then opens none.
          await tx`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${userId}`;
          await tx`DELETE FROM sessions WHERE user_id = ${userId}`;
          return openSession(tx, { userId, courseId, passwordHash });
        })
        .catch((e: unknown) => {
          // All is undone: the link still works.
          if (e instanceof NoSingleCourse) return e;
          throw e;
        });
      if (session instanceof NoSingleCourse) return c.json({ error: "no_single_course" }, 409);
      if (session === null) return c.json({ error: "invalid_reset" }, 400);
      sendSession(c, session);
      return c.json({ ok: true });
    })
    .post("/login", async (c) => {
      const body = await readStrings(c.req.raw, ["email", "password"]);
      if (!body) return c.json({ error: "bad_request" }, 400);
      const [user] = await sql<{ id: string; password_hash: string }[]>`
        SELECT id, password_hash FROM users WHERE email = ${body.email.trim().toLowerCase()}`;
      const passwordOk = await verifyPassword(body.password, user?.password_hash ?? (await unknownUserHash));
      if (!user || !passwordOk) {
        return c.json({ error: "invalid_credentials" }, 401);
      }
      const courseId = await onlyCourse(sql, user.id);
      if (courseId === null) return c.json({ error: "no_single_course" }, 409);
      const session = await openSession(sql, {
        userId: user.id,
        courseId,
        passwordHash: user.password_hash,
      });
      // The password was changed since it was checked.
      if (!session) return c.json({ error: "invalid_credentials" }, 401);
      sendSession(c, session);
      return c.json({ ok: true });
    })
    .post("/logout", async (c) => {
      await endSession(c, sql);
      return c.json({ ok: true });
    });
}

/** Undoes a reset. */
class NoSingleCourse extends Error {}

/** The shed has one course per account; choosing a course comes later. */
async function onlyCourse(sql: Sql | TransactionSql, userId: string): Promise<string | null> {
  const enrollments = await sql<{ course_id: string }[]>`
    SELECT course_id FROM enrollments WHERE user_id = ${userId}`;
  const [only] = enrollments;
  return only && enrollments.length === 1 ? only.course_id : null;
}

async function readStrings<K extends string>(req: Request, keys: K[]): Promise<Record<K, string> | null> {
  const body: unknown = await req.json().catch(() => null);
  if (typeof body !== "object" || body === null) return null;
  const out = {} as Record<K, string>;
  for (const key of keys) {
    const value = (body as Record<string, unknown>)[key];
    if (typeof value !== "string" || value === "") return null;
    out[key] = value;
  }
  return out;
}
