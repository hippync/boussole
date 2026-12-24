// The fake-model mode of `pnpm dev:fake`: its start-up barriers, and that it only reads the course.
import type { AddressInfo } from "node:net";
import net from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createTutor } from "../../../packages/harness/src/turn/index.ts";
import { FAKE_PHRASING, fakeDeps, refuseUnsafe, startFakeApi } from "../scripts/fake-api.ts";
import { createApp } from "../src/app.ts";
import { noQuiz, post } from "./helpers.ts";
import { appSql, endAll, harness, owner, student, tutoringCourse } from "./tutoring-fixture.ts";

let course: string;
let drop: () => Promise<void>;
beforeAll(async () => void ({ course, drop } = await tutoringCourse()));
afterAll(async () => {
  await drop();
  await endAll();
});

const local = "postgres://u:motdepasse@localhost:5433/db";
const vars = { APP_DATABASE_URL: local, HARNESS_DATABASE_URL: local };

describe("refuseUnsafe", () => {
  it.each([undefined, "development", "test"])("accepts NODE_ENV %s on a local database", (NODE_ENV) => {
    expect(() => refuseUnsafe({ ...vars, NODE_ENV })).not.toThrow();
  });
  it.each(["production", "Production", "prod", "staging", ""])("refuses NODE_ENV %j", (NODE_ENV) => {
    expect(() => refuseUnsafe({ ...vars, NODE_ENV })).toThrow(/NODE_ENV/);
  });
  it.each(["postgres://u:p@127.0.0.1/db", "postgres://u:p@[::1]:5433/db", `${local}?host=localhost`])(
    "accepts %s",
    (url) => {
      expect(() => refuseUnsafe({ ...vars, APP_DATABASE_URL: url })).not.toThrow();
    },
  );
  const remote = [
    "postgres://u:motdepasse@db.exemple.invalid/db",
    // postgres.js prefers ?host= to the host of the URL.
    `${local}?host=db.exemple.invalid`,
    "postgres://u:motdepasse@localhost,db.exemple.invalid/db",
    "",
  ];
  it.each(["APP_DATABASE_URL", "HARNESS_DATABASE_URL"].flatMap((name) => remote.map((url) => [name, url])))(
    "refuses %s=%s, without quoting it",
    (name, url) => {
      const run = () => refuseUnsafe({ ...vars, [name as string]: url });
      expect(run).toThrow(name);
      expect(run).not.toThrow(/motdepasse/);
    },
  );
});

describe("startFakeApi", () => {
  const proto = net.Socket.prototype as unknown as { connect: (...args: unknown[]) => net.Socket };
  const connectBefore = proto.connect;
  let stop: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await stop?.();
    stop = undefined;
    proto.connect = connectBefore;
  });
  const env = { ...process.env, PORT: "0" };

  it.each([
    ["in production", { ...env, NODE_ENV: "production" }, /NODE_ENV/],
    ["on a remote database", { ...env, APP_DATABASE_URL: "postgres://u:p@db.exemple.invalid/db" }, /APP_/],
  ])("does not start %s", async (_, unsafe, message) => {
    await expect(
      startFakeApi(unsafe).then((started) => {
        stop = started.stop;
      }),
    ).rejects.toThrow(message);
  });

  it("listens on 127.0.0.1 only, and blocks the network", async () => {
    // Under the test's own block: records what startFakeApi's block lets through.
    const passed: unknown[] = [];
    proto.connect = function (this: net.Socket, ...args) {
      passed.push(args);
      return connectBefore.apply(this, args);
    };
    const started = await startFakeApi(env);
    stop = started.stop;
    expect((started.server.address() as AddressInfo).address).toBe("127.0.0.1");

    passed.length = 0;
    expect(() => net.connect(443, "exemple.invalid")).toThrow(/Network blocked/);
    expect(passed).toEqual([]);
  });

  it("serves the quiz", async () => {
    const { server, stop: end } = await startFakeApi(env);
    stop = end;
    const { cookie } = await student(
      createApp(appSql, createTutor({ ...fakeDeps(), app: appSql, harness }), noQuiz),
      course,
    );
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/quizzes/notion-inconnue`, { headers: { cookie } });
    // An unknown notion, answered by the real quiz: a stub would give a 500.
    expect(res.status).toBe(404);
  });
});

it("answers in French on a course without fake vectors, and leaves the course unchanged", async () => {
  // The fixture's vectors are not those of the fake embedder, as with a course loaded with Titan.
  const chunks = () => owner`SELECT * FROM chunks WHERE course_id = ${course} ORDER BY id`;
  const before = await chunks();
  const app = createApp(appSql, createTutor({ ...fakeDeps(), app: appSql, harness }), noQuiz);
  const { cookie } = await student(app, course);
  for (const path of ["/messages", "/exercises/X1/messages"]) {
    const res = await post(app, path, { text: "Pourquoi le guide choisit ce chemin ?" }, cookie);
    expect(((await res.json()) as { reply: string }).reply).toContain(FAKE_PHRASING);
  }
  expect(await chunks()).toEqual(before);
});
