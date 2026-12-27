import type { Sql } from "@boussole/db";
import type { Hono } from "hono";
import type { Quiz } from "../../../packages/harness/src/checks/quiz.ts";
import type { Tutor } from "../../../packages/harness/src/turn/index.ts";
import { hashToken, newToken } from "../src/auth/crypto.ts";
import type { AppEnv } from "../src/auth/session.ts";

export async function invite(
  owner: Sql,
  { email, course, role = "student" }: { email: string; course: string; role?: "student" | "prof" },
): Promise<string> {
  const token = newToken();
  await owner`
    INSERT INTO invitations (token_hash, email, course_id, role, expires_at)
    VALUES (${hashToken(token)}, ${email}, ${course}, ${role}, now() + interval '1 day')`;
  return token;
}

export function post(app: Hono<AppEnv>, path: string, body: unknown, cookie?: string): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cookie) headers.cookie = cookie;
  return Promise.resolve(app.request(path, { method: "POST", headers, body: JSON.stringify(body) }));
}

/** The `name=value` part of the session cookie the response sets. */
export function sessionCookie(res: Response): string {
  const header = res.headers.get("set-cookie");
  if (!header) throw new Error("Response set no cookie.");
  return header.split(";")[0] ?? "";
}

const noQuizCall = () => Promise.reject(new Error("This test does not expect a quiz call"));
/** For tests of routes that never touch the quiz. */
export const noQuiz: Quiz = { questions: noQuizCall, submit: noQuizCall, statuses: noQuizCall };

/** For tests of routes that never start a turn. */
export const noTutor: Tutor = {
  turn: () => Promise.reject(new Error("This test does not expect a tutoring turn")),
  ladder: () => Promise.reject(new Error("This test does not expect a hint ladder")),
};

/** A reset link of the account, as `pnpm reset-password` makes it. */
export async function resetLink(owner: Sql, email: string, life = "1 day"): Promise<string> {
  const token = newToken();
  await owner`
    INSERT INTO password_resets (user_id, token_hash, expires_at)
    SELECT id, ${hashToken(token)}, now() + ${life}::interval FROM users WHERE email = ${email}
    ON CONFLICT (user_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at`;
  return token;
}
