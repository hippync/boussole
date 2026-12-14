import { connect, env, loadEnv } from "@boussole/db";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

loadEnv();
const port = Number(process.env.PORT ?? 3000);
serve({ fetch: createApp(connect(env("APP_DATABASE_URL"))).fetch, port });
console.log(`API on http://localhost:${port}`);
