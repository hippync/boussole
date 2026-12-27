// Invariants of a password reset (docs/SECURITY.md): it gives no fresh hint budget, and only the owner role makes a link.
import { afterAll, beforeAll, expect, it } from "vitest";
import { post, resetLink, sessionCookie } from "../helpers.ts";
import {
  api,
  appSql,
  endAll,
  harness,
  MAX_CHECKS,
  owner,
  setState,
  student,
  tutoringCourse,
  UNKNOWN_WRONG,
} from "../tutoring-fixture.ts";

const NEW = "un-autre-mot-de-passe";
let course: string;
let drop: () => Promise<void>;
beforeAll(async () => void ({ course, drop } = await tutoringCourse()));
afterAll(async () => {
  await drop();
  await endAll();
});

/** Resets the password of the account; gives the cookie of the new session. */
async function reset(app: ReturnType<typeof api>["app"], user: string): Promise<string> {
  const [row] = await owner<{ email: string }[]>`SELECT email FROM users WHERE id = ${user}`;
  const res = await post(app, "/auth/password-reset", {
    token: await resetLink(owner, row?.email ?? ""),
    password: NEW,
  });
  expect(res.status).toBe(200);
  return sessionCookie(res);
}

it("a reset gives back no check and no hint level", async () => {
  const { app } = api();
  const { cookie, id } = await student(app, course);
  await setState(id, course, "X1", { hint_level: 2, checks_used: MAX_CHECKS - 1 });
  const attempt = async (cookie: string) =>
    (await (await post(app, "/exercises/X1/attempts", { text: UNKNOWN_WRONG }, cookie)).json()) as object;
  const ladder = async (cookie: string) =>
    (await (await app.request("/exercises/X1", { headers: { cookie } })).json()) as object;
  expect(await attempt(cookie)).toMatchObject({ checks_left: 0, answer_check: "wrong" });
  const before = await ladder(cookie);
  expect(before).toMatchObject({ checks_left: 0 });

  const after = await reset(app, id);
  expect(await ladder(after)).toEqual(before);
  expect(await attempt(after)).toMatchObject({ checks_left: 0, answer_check: "not_checked" });
});

it("a reset changes no row of the student but the password, the sessions and the link", async () => {
  const { app } = api();
  const { cookie, id } = await student(app, course);
  await post(app, "/exercises/X1/attempts", { text: UNKNOWN_WRONG }, cookie);
  for (const score of [1, 3])
    await owner`INSERT INTO quiz_submissions (user_id, course_id, notion_id, answers, score, total)
                VALUES (${id}, ${course}, 'notion-X1', '[]', ${score}, 3)`;
  // Every table that holds something of a student, those added later included.
  const tables = (
    await owner<{ name: string }[]>`
      SELECT c.table_name AS name FROM information_schema.columns c JOIN information_schema.tables t
        USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND c.column_name = 'user_id' AND t.table_type = 'BASE TABLE'
        AND c.table_name NOT IN ('sessions', 'password_resets') ORDER BY 1`
  ).map((t) => t.name);
  expect(tables).toEqual(expect.arrayContaining(["enrollments", "hint_state", "quiz_submissions", "traces"]));
  const rows = async () => {
    const all: Record<string, unknown> = {
      users: await owner`SELECT to_jsonb(u) - 'password_hash' AS row FROM users u WHERE id = ${id}`,
    };
    for (const table of tables)
      all[table] = await owner`
        SELECT to_jsonb(t) AS row FROM ${owner(table)} t WHERE user_id = ${id} ORDER BY to_jsonb(t)::text`;
    return all;
  };
  const before = await rows();
  for (const table of ["users", "enrollments", "hint_state", "quiz_submissions", "traces"])
    expect([table, before[table]]).not.toEqual([table, []]);
  await reset(app, id);
  expect(await rows()).toEqual(before);
});

it("the API can use a reset link and never make one; the harness role sees none", async () => {
  const { app } = api();
  const { id } = await student(app, course);
  const denied = /permission denied/;
  const row = [id, "hash", "2100-01-01"] as const;
  for (const role of [appSql, harness])
    await expect(
      role`INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (${row[0]}, ${row[1]}, ${row[2]})`,
    ).rejects.toThrow(denied);
  await expect(appSql`UPDATE password_resets SET expires_at = now()`).rejects.toThrow(denied);
  await expect(harness`SELECT 1 FROM password_resets`).rejects.toThrow(denied);
  await expect(harness`DELETE FROM password_resets`).rejects.toThrow(denied);
  const rights = await owner`
    SELECT grantee, privilege_type FROM information_schema.role_table_grants
    WHERE table_name = 'password_resets' AND grantee <> current_user ORDER BY 1, 2`;
  expect(rights.map((r) => Object.values(r))).toEqual([
    ["boussole_app", "DELETE"],
    ["boussole_app", "SELECT"],
  ]);
  // A right on one column is not in the list above.
  const columns = await owner`
    SELECT DISTINCT grantee, privilege_type FROM information_schema.column_privileges
    WHERE table_name = 'password_resets' AND grantee <> current_user ORDER BY 1, 2`;
  expect(columns.map((r) => Object.values(r))).toEqual([["boussole_app", "SELECT"]]);
});
