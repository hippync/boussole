import { connect, env, loadEnv } from "@boussole/db";
import { serve } from "@hono/node-server";
import { createQuiz } from "../../../packages/harness/src/checks/quiz.ts";
import { bedrockDeps, refuseFakeEmbeddings } from "../../../packages/harness/src/turn/bedrock.ts";
import { createTutor } from "../../../packages/harness/src/turn/index.ts";
import { createApp } from "./app.ts";

loadEnv();
const port = Number(process.env.PORT ?? 3000);
// Stops here when a model ID is missing or a course has fake embeddings: the API never serves a fake model.
const deps = await bedrockDeps();
const sql = connect(env("APP_DATABASE_URL"));
await refuseFakeEmbeddings(sql);
const harness = connect(env("HARNESS_DATABASE_URL"));
const tutor = createTutor({ ...deps, app: sql, harness });
const quiz = createQuiz({ app: sql, harness });
serve({ fetch: createApp(sql, tutor, quiz).fetch, port });
console.log(`API on http://localhost:${port}`);
