// Invariant: a new table in public is closed to the student-facing role until a migration grants it.
// Traces and validator data will live in public; they must not open to students by default.
import { randomUUID } from "node:crypto";
import { connect, env } from "@boussole/db";
import { afterAll, expect, it } from "vitest";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const table = `probe_${randomUUID().replaceAll("-", "")}`;
afterAll(async () => {
  await owner.unsafe(`DROP TABLE IF EXISTS public.${table}`);
  await Promise.all([owner.end(), appSql.end()]);
});

it("does not open a new public table to the app role", async () => {
  await owner.unsafe(`CREATE TABLE public.${table} (id int)`);
  await expect(appSql.unsafe(`SELECT * FROM public.${table}`)).rejects.toThrow(/permission denied/);
});
