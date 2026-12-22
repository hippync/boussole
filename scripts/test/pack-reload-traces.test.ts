// Reloading a course pack keeps its traces (#45): the course row is upserted, never deleted, and traces have
// no foreign key on the notions and exercises a reload replaces.
import { fileURLToPath } from "node:url";
import { connect, env } from "@boussole/db";
import { afterAll, expect, it } from "vitest";
import { createStudent } from "../../test/fixtures.ts";
import { fakeEmbedder } from "../pack/embedder.ts";
import { loadPack } from "../pack/load.ts";

const PILOT = "agents-ia-pilote";
const owner = connect(env("DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let user: string | undefined;
afterAll(async () => {
  if (user) await owner`DELETE FROM users WHERE id = ${user}`;
  await Promise.all([owner.end(), harness.end()]);
});

it("keeps existing trace rows when the pilot pack is loaded again", async () => {
  user = await createStudent(owner, PILOT);
  const [exercise] = await owner<{ id: string; notion_id: string }[]>`
    SELECT id, notion_id FROM exercises WHERE course_id = ${PILOT} ORDER BY id LIMIT 1`;
  if (!exercise) throw new Error("Load the pilot pack first: pnpm pack:load agents-ia");
  await harness`INSERT INTO traces (user_id, course_id, exercise_id, notion_id, action, steps, hint_level,
                                    llm_calls, tokens, latency_ms)
                VALUES (${user}, ${PILOT}, ${exercise.id}, ${exercise.notion_id}, 'ask_hint', '{gate}', 0, 0, 0, 1)`;

  await loadPack(
    owner,
    fileURLToPath(new URL("../../course-packs/agents-ia", import.meta.url)),
    fakeEmbedder,
  );

  expect(await owner`SELECT exercise_id FROM traces WHERE user_id = ${user}`).toEqual([
    { exercise_id: exercise.id },
  ]);
});
