// The API on a fake model, for `pnpm dev:fake` only: to build and try the screens without AWS.
import { connect, env, loadEnv } from "@boussole/db";
import { serve } from "@hono/node-server";
import { createTutor } from "../../../packages/harness/src/turn/index.ts";
import { blockNetwork } from "../../../test/no-network.ts";
import { createApp } from "../src/app.ts";
import { fakeDeps, refuseUnsafe } from "./fake-deps.ts";

loadEnv();
refuseUnsafe(process.env);
blockNetwork();
const port = Number(process.env.PORT ?? 3000);
const sql = connect(env("APP_DATABASE_URL"));
const tutor = createTutor({ ...fakeDeps(), app: sql, harness: connect(env("HARNESS_DATABASE_URL")) });
serve({ fetch: createApp(sql, tutor).fetch, port, hostname: "127.0.0.1" });
console.log("FAKE MODEL: fake model, judge and embedder. Not for students.");
console.log(`API on http://localhost:${port}`);
