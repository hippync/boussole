// The fake-model mode of `pnpm dev:fake`: where it refuses to start, and that it only reads the course.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTutor } from "../../../packages/harness/src/turn/index.ts";
import { FAKE_PHRASING, fakeDeps, refuseUnsafe } from "../scripts/fake-deps.ts";
import { createApp } from "../src/app.ts";
import { post } from "./helpers.ts";
import { appSql, endAll, harness, owner, student, tutoringCourse } from "./tutoring-fixture.ts";

let course: string;
let drop: () => Promise<void>;
beforeAll(async () => void ({ course, drop } = await tutoringCourse()));
afterAll(async () => {
  await drop();
  await endAll();
});

describe("refuseUnsafe", () => {
  const local = "postgres://u:motdepasse@localhost:5433/db";
  const vars = { APP_DATABASE_URL: local, HARNESS_DATABASE_URL: local };
  it("accepts a local database", () => {
    expect(() => refuseUnsafe(vars)).not.toThrow();
  });
  it("refuses production", () => {
    expect(() => refuseUnsafe({ ...vars, NODE_ENV: "production" })).toThrow(/production/);
  });
  it.each(["APP_DATABASE_URL", "HARNESS_DATABASE_URL"])("refuses a remote %s, without quoting it", (name) => {
    const run = () => refuseUnsafe({ ...vars, [name]: "postgres://u:motdepasse@db.exemple.invalid/db" });
    expect(run).toThrow(name);
    expect(run).not.toThrow(/motdepasse/);
  });
});

it("answers in French on a course without fake vectors, and leaves the course unchanged", async () => {
  // The fixture's vectors are not those of the fake embedder, as with a course loaded with Titan.
  const chunks = () => owner`SELECT * FROM chunks WHERE course_id = ${course} ORDER BY id`;
  const before = await chunks();
  const app = createApp(appSql, createTutor({ ...fakeDeps(), app: appSql, harness }));
  const { cookie } = await student(app, course);
  for (const path of ["/messages", "/exercises/X1/messages"]) {
    const res = await post(app, path, { text: "Pourquoi le guide choisit ce chemin ?" }, cookie);
    expect(((await res.json()) as { reply: string }).reply).toContain(FAKE_PHRASING);
  }
  expect(await chunks()).toEqual(before);
});
