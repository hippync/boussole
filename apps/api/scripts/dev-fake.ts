// The API on a fake model, for `pnpm dev:fake` only: to build and try the screens without AWS.
import { loadEnv } from "@boussole/db";
import { startFakeApi } from "./fake-api.ts";

loadEnv();
await startFakeApi(process.env);
console.log("FAKE MODEL: fake model, judge and embedder. Not for students.");
console.log(`API on http://localhost:${process.env.PORT ?? 3000}`);
