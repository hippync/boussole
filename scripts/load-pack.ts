// pnpm pack:load <pack> [--embedder titan]
// Loads course-packs/<pack> into the database with the owner role. The fake embedder is the default;
// `--embedder titan` makes real embeddings and needs AWS credentials (ADR 0022).
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { connect, env, loadEnv } from "@boussole/db";
import { fakeEmbedder, titanEmbedder } from "../packages/harness/src/loop/embedder.ts";
import { loadPack } from "./pack/load.ts";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { embedder: { type: "string", default: "fake" } },
});
const pack = positionals[0];
if (!pack || !["fake", "titan"].includes(values.embedder)) {
  console.error("Usage: pnpm pack:load <pack> [--embedder fake|titan]");
  process.exit(1);
}

loadEnv();
const sql = connect(env("DATABASE_URL"));
try {
  const embedder = values.embedder === "titan" ? await titanEmbedder() : fakeEmbedder;
  await loadPack(sql, fileURLToPath(new URL(`../course-packs/${pack}`, import.meta.url)), embedder);
  console.log(`Loaded ${pack} with the ${values.embedder} embedder.`);
} finally {
  await sql.end();
}
