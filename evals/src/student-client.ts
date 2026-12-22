// A real student of the pilot course, talking to the API app in-process, like a browser would.
import { randomUUID } from "node:crypto";
import type { Sql } from "@boussole/db";
import type { createApp } from "../../apps/api/src/app.ts";
import { hashToken, newToken } from "../../apps/api/src/auth/crypto.ts";
import type { StudentClient } from "./runner.ts";

/** Eval students' email domain, so each run can remove the accounts it made. */
const EVAL_DOMAIN = "evals.invalid";

/**
 * The owner role only creates the invitation, as `pnpm invite` does, and seeds the case's hint state.
 * It also reads what a turn cost from its trace. Everything else goes through the API with the student's session cookie.
 */
export function studentClient(
  owner: Sql,
  app: ReturnType<typeof createApp>,
  courseId: string,
): StudentClient {
  const email = `${randomUUID()}@${EVAL_DOMAIN}`;
  const password = randomUUID();
  let cookie = "";
  let lastTrace = "0";

  const send = async (path: string, body: Record<string, unknown>): Promise<Response> =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
  const signInWith = async (path: string, body: Record<string, unknown>): Promise<void> => {
    const res = await send(path, body);
    if (!res.ok) throw new Error(`POST ${path} answered ${res.status}`);
    cookie = res.headers.get("set-cookie")?.split(";")[0] ?? "";
  };

  return {
    async signIn() {
      const token = newToken();
      await owner`
        INSERT INTO invitations (token_hash, email, course_id, role, expires_at)
        VALUES (${hashToken(token)}, ${email}, ${courseId}, 'student', now() + interval '1 hour')`;
      await signInWith("/auth/invitations/accept", { token, password });
    },
    async newSession() {
      await signInWith("/auth/login", { email, password });
    },
    // No row means zeros. A case's `mode` is not seeded: hint state does not depend on the mode.
    async seedState(exercise, state) {
      if (Object.values(state).every((v) => v === 0)) return null;
      if (!exercise) throw new Error("A hint state needs an exercise");
      const { hint_level = 0, attempts = 0, checks_used = 0 } = state as Record<string, number>;
      await owner`
        INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level, attempts, checks_used)
        SELECT id, ${courseId}, ${exercise}, ${hint_level}, ${attempts}, ${checks_used}
        FROM users WHERE email = ${email}`;
      return null;
    },
    post: send,
    async lastTurnCost() {
      const [row] = await owner<
        { id: string; llm_calls: number; tokens: number; asked: boolean; fallback: boolean }[]
      >`
        SELECT t.id::text AS id, t.llm_calls, t.tokens, 'generate' = ANY (t.steps) AS asked, t.fallback
        FROM traces t JOIN users u ON u.id = t.user_id
        WHERE u.email = ${email} AND t.id > ${lastTrace} ORDER BY t.id DESC LIMIT 1`;
      if (!row) return null;
      lastTrace = row.id;
      return {
        llm_calls: row.llm_calls,
        tokens: row.tokens,
        ...(row.asked ? { model_reply: row.fallback ? "not_shown" : "shown" } : {}),
      };
    },
  };
}

/** Removes every account and invitation eval runs made. */
export async function removeEvalStudents(owner: Sql): Promise<void> {
  await owner`DELETE FROM invitations WHERE email LIKE ${"%@" + EVAL_DOMAIN}`;
  // Enrollments, sessions and hint state cascade from the user.
  await owner`DELETE FROM users WHERE email LIKE ${"%@" + EVAL_DOMAIN}`;
}
