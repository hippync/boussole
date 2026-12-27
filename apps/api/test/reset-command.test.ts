// `pnpm reset-password`, run as the owner runs it, on the database of the tests.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createCourse, createStudent, dropCourse, testEmail } from "../../../test/fixtures.ts";
import { hashToken } from "../src/auth/crypto.ts";
import { invite } from "./helpers.ts";

const owner = connect(env("DATABASE_URL"));
const SCRIPT = fileURLToPath(new URL("../scripts/reset-password.ts", import.meta.url));
const API = fileURLToPath(new URL("..", import.meta.url));
let course: string;
let user: string;
let email: string;

beforeAll(async () => {
  course = await createCourse(owner);
  user = await createStudent(owner, course);
  const [row] = await owner<{ email: string }[]>`SELECT email FROM users WHERE id = ${user}`;
  email = row?.email ?? "";
});
afterAll(async () => {
  await dropCourse(owner, course);
  await owner.end();
});

async function run(...args: string[]): Promise<{ code: number; out: string; err: string }> {
  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", SCRIPT, ...args],
      { cwd: API },
    );
    return { code: 0, out: stdout, err: stderr };
  } catch (e) {
    const { code, stdout, stderr } = e as { code: number; stdout: string; stderr: string };
    return { code, out: stdout, err: stderr };
  }
}
const saved = () =>
  owner<{ token_hash: string; minutes: number }[]>`
    SELECT token_hash, round(extract(epoch FROM expires_at - now()) / 60)::int AS minutes
    FROM password_resets WHERE user_id = ${user}`;
const tokenIn = (out: string) => /#reinitialisation=([\w-]{43})\n/.exec(out)?.[1] ?? "";

it("prints a link once, keeps only its hash for 24 hours, and a second link replaces the first", async () => {
  const first = await run("--email", email);
  expect(first).toMatchObject({ code: 0, err: "" });
  expect(first.out).toContain("http://localhost:5173/#reinitialisation=");
  const token = tokenIn(first.out);
  expect(token).toHaveLength(43);
  expect(first.out.split(token)).toHaveLength(2);
  expect(first.out).toContain(`Password reset link for ${email} (`);
  const [row] = await saved();
  expect(row?.token_hash).toBe(hashToken(token));
  expect(row?.minutes).toBeGreaterThanOrEqual(24 * 60 - 1);
  expect(row?.minutes).toBeLessThanOrEqual(24 * 60);

  const second = await run("--email", ` ${email.toUpperCase()} `);
  expect(tokenIn(second.out)).not.toBe(token);
  // The account found, not what was typed.
  expect(second.out).toContain(`Password reset link for ${email} (`);
  expect((await saved()).map((r) => r.token_hash)).toEqual([hashToken(tokenIn(second.out))]);
}, 30_000);

it("refuses an email without an account, an invitation never accepted, and no email", async () => {
  const invited = testEmail();
  await invite(owner, { email: invited, course });
  const [before] = await owner`SELECT count(*) FROM password_resets`;
  const [unknown, pending, none] = await Promise.all([
    run("--email", testEmail()),
    run("--email", invited),
    run(),
  ]);
  for (const refused of [unknown, pending]) {
    expect(refused).toMatchObject({ code: 1, out: "" });
    expect(refused.err).toBe(
      "No account for this email. If the invitation was never accepted, send its link again or make a new one with pnpm invite.\n",
    );
  }
  expect(none).toEqual({ code: 1, out: "", err: "Usage: pnpm reset-password --email <email>\n" });
  expect((await owner`SELECT count(*) FROM password_resets`)[0]).toEqual(before);
}, 30_000);

it("refuses a command it does not understand in one line, and makes no link", async () => {
  const usage = "Usage: pnpm reset-password --email <email>\n";
  const before = await saved();
  const [twice, plain, unknown, noValue] = await Promise.all([
    run("--email", email, "--email", testEmail()),
    run(email),
    run("--email", email, "--course", course),
    run("--email"),
  ]);
  expect(twice).toEqual({ code: 1, out: "", err: `Give --email only once. ${usage}` });
  for (const refused of [plain, unknown, noValue]) expect(refused).toEqual({ code: 1, out: "", err: usage });
  expect(await saved()).toEqual(before);
}, 30_000);
