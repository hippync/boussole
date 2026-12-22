// The real model, judge and embedder of a turn: refused at start when something is missing, never a silent fake.
import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, dropCourse } from "../../../../test/fixtures.ts";
import { chunkEmbeddingText, fakeEmbedder } from "../../src/loop/embedder.ts";
import { bedrockDeps, refuseFakeEmbeddings } from "../../src/turn/bedrock.ts";

const owner = connect(env("DATABASE_URL"));
const app = connect(env("APP_DATABASE_URL"));
const id = "ca.anthropic.claude-haiku-5-5";
let course: string;
beforeAll(async () => {
  course = await createCourse(owner);
  await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions)
              VALUES (${course}, 'n', 'Notion', 'prof', '{}', '{}')`;
});
afterAll(async () => {
  await dropCourse(owner, course);
  await Promise.all([owner.end(), app.end()]);
});

describe("bedrockDeps", () => {
  it.each([
    [{ BEDROCK_JUDGE_MODEL_ID: id }, /BEDROCK_MODEL_ID/],
    [{ BEDROCK_MODEL_ID: id }, /BEDROCK_JUDGE_MODEL_ID/],
  ])("refuses %o and names the missing variable", async (vars, message) => {
    await expect(bedrockDeps(vars)).rejects.toThrow(message);
  });

  it("uses the two models the owner named", async () => {
    const deps = await bedrockDeps({ BEDROCK_MODEL_ID: id, BEDROCK_JUDGE_MODEL_ID: id });
    expect([deps.provider.modelId, deps.judge.provider.modelId]).toEqual([id, id]);
  });
});

describe("refuseFakeEmbeddings", () => {
  const load = async (vector: number[]) => {
    await owner`DELETE FROM chunks WHERE course_id = ${course}`;
    await owner`INSERT INTO chunks (course_id, id, notion_id, type, source, section, text, embedding)
                VALUES (${course}, 'c', 'n', 'definition', 'prof', 'S', 'Un passage.', ${`[${vector.join(",")}]`}::vector)`;
  };
  it("refuses a course loaded with the fake embedder, and accepts another", async () => {
    const [fake] = await fakeEmbedder.embed([chunkEmbeddingText("Cours de test", "Notion", "Un passage.")]);
    await load(fake ?? []);
    await expect(refuseFakeEmbeddings(app, course)).rejects.toThrow(/--embedder titan/);
    await load([1, ...Array<number>(1023).fill(0)]);
    await expect(refuseFakeEmbeddings(app, course)).resolves.toBeUndefined();
  });
});
