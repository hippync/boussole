import type { Sql, TransactionSql } from "@boussole/db";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { hashToken, newToken } from "./crypto.ts";

export type Role = "student" | "prof";

/** Who is calling and in which course. Routes read this, never the request body. */
export interface Session {
  userId: string;
  courseId: string;
  role: Role;
}

export type AppEnv = { Variables: { session: Session } };

const COOKIE = "boussole_session";
/** Whose page sent the request. It can only refuse: the session alone says who is calling. */
const PAGE_USER = "x-boussole-user";
const TTL_DAYS = 30;

/**
 * Saves a new session and gives its token for `sendSession`, or null when the account's password is no longer the one
 * of `passwordHash`: a reset that ends meanwhile closes every session, so none may open behind it.
 */
export async function openSession(
  sql: Sql | TransactionSql,
  { userId, courseId, passwordHash }: { userId: string; courseId: string; passwordHash: string },
): Promise<string | null> {
  const token = newToken();
  const opened = await sql`
    INSERT INTO sessions (token_hash, user_id, course_id, expires_at)
    SELECT ${hashToken(token)}, id, ${courseId}, now() + make_interval(days => ${TTL_DAYS})
    FROM users WHERE id = ${userId} AND password_hash = ${passwordHash}
    FOR SHARE`;
  return opened.count === 1 ? token : null;
}

export function sendSession(c: Context, token: string): void {
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: "Lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TTL_DAYS * 24 * 3600,
  });
}

export async function endSession(c: Context, sql: Sql): Promise<void> {
  const token = getCookie(c, COOKIE);
  if (token) await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
  deleteCookie(c, COOKIE, { path: "/" });
}

/** Rejects the request unless the cookie names a live session; the role comes from the enrollment. */
export function requireSession(sql: Sql) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const token = getCookie(c, COOKIE);
    if (!token) return c.json({ error: "unauthenticated" }, 401);
    const [row] = await sql<{ user_id: string; course_id: string; role: Role }[]>`
      SELECT s.user_id, s.course_id, e.role
      FROM sessions s
      JOIN enrollments e USING (user_id, course_id)
      WHERE s.token_hash = ${hashToken(token)} AND s.expires_at > now()`;
    if (!row) return c.json({ error: "unauthenticated" }, 401);
    // Another tab signed in to another account since this page was opened: its text must not count for that account.
    const pageUser = c.req.header(PAGE_USER);
    if (pageUser !== undefined && pageUser !== row.user_id) return c.json({ error: "account_changed" }, 409);
    c.set("session", { userId: row.user_id, courseId: row.course_id, role: row.role });
    await next();
  });
}
