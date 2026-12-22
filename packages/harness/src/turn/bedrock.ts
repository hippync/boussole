// The real model, judge and embedder of a turn. The API and the eval run on a real model both start here, and stop
// when something is missing: nothing falls back to a fake.
import type { Sql } from "@boussole/db";
import { bedrockProvider, judgeBedrockProvider } from "../loop/bedrock.ts";
import { chunkEmbeddingText, fakeEmbedder, titanEmbedder } from "../loop/embedder.ts";
import type { TutorDeps } from "./index.ts";

/** Throws, naming the variable, when BEDROCK_MODEL_ID or BEDROCK_JUDGE_MODEL_ID is missing. Makes no AWS call. */
export async function bedrockDeps(
  env: Record<string, string | undefined> = process.env,
): Promise<Pick<TutorDeps, "provider" | "judge" | "embed">> {
  const provider = bedrockProvider(env);
  const judge = { provider: judgeBedrockProvider(env) };
  const titan = await titanEmbedder();
  return { provider, judge, embed: async (text) => (await titan.embed([text]))[0] ?? [] };
}

/** Real query vectors against fake chunk vectors would rank passages at random, with no error. No AWS call. */
export async function refuseFakeEmbeddings(app: Sql, courseId?: string): Promise<void> {
  const rows = await app<
    { course: string; title: string; notion: string; text: string; embedding: string }[]
  >`
    SELECT DISTINCT ON (c.id) c.id AS course, c.title, n.title AS notion, k.text, k.embedding::text AS embedding
    FROM courses c JOIN notions n ON n.course_id = c.id JOIN chunks k ON k.course_id = c.id AND k.notion_id = n.id
    WHERE ${courseId === undefined ? app`true` : app`c.id = ${courseId}`}
    ORDER BY c.id, k.id`;
  for (const row of rows) {
    const [fake = []] = await fakeEmbedder.embed([chunkEmbeddingText(row.title, row.notion, row.text)]);
    const stored = JSON.parse(row.embedding) as number[];
    if (fake.every((v, i) => Math.abs(v - (stored[i] ?? 0)) < 1e-5))
      throw new Error(
        `Course ${row.course} was loaded with fake embeddings: run pnpm pack:load <pack> --embedder titan.`,
      );
  }
}
