import type { Sql } from "@boussole/db";
import { Hono } from "hono";
import { hashPassword, hashToken, verifyPassword } from "./crypto.ts";
import { type AppEnv, endSession, startSession } from "./session.ts";

const MIN_PASSWORD_LENGTH = 10;
// Checked when the email is unknown, so login takes as long as with a wrong password.
const UNKNOWN_USER_HASH = hashPassword("unknown-user");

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
      await startSession(c, sql, result.userId, result.courseId);
      return c.json({ ok: true });
    })
    .post("/login", async (c) => {
      const body = await readStrings(c.req.raw, ["email", "password"]);
      if (!body) return c.json({ error: "bad_request" }, 400);
      const [user] = await sql<{ id: string; password_hash: string }[]>`
        SELECT id, password_hash FROM users WHERE email = ${body.email.trim().toLowerCase()}`;
      const passwordOk = await verifyPassword(
        body.password,
        user?.password_hash ?? (await UNKNOWN_USER_HASH),
      );
      if (!user || !passwordOk) {
        return c.json({ error: "invalid_credentials" }, 401);
      }
      // The shed has one course per account; choosing a course comes later.
      const enrollments = await sql<{ course_id: string }[]>`
        SELECT course_id FROM enrollments WHERE user_id = ${user.id}`;
      const [only] = enrollments;
      if (!only || enrollments.length !== 1) return c.json({ error: "no_single_course" }, 409);
      await startSession(c, sql, user.id, only.course_id);
      return c.json({ ok: true });
    })
    .post("/logout", async (c) => {
      await endSession(c, sql);
      return c.json({ ok: true });
    });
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
