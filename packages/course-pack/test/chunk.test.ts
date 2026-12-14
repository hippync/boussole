import { describe, expect, it } from "vitest";
import { Chunk } from "../src/index.ts";

const valid = {
  id: "agents.loop/definition-1",
  notion: "agents.loop",
  type: "definition",
  source: "hors_cours",
  section: "Notion 2 › La boucle",
  misconception: "plans_everything_upfront",
  text: "Le harness renvoie le résultat de l'outil au modèle, puis le rappelle.",
};

describe("Chunk", () => {
  it("accepts a chunk with an authored ID", () => {
    expect(Chunk.safeParse(valid).success).toBe(true);
  });

  it("accepts a chunk with no linked misconception", () => {
    const noMisconception: Partial<typeof valid> = { ...valid };
    delete noMisconception.misconception;
    expect(Chunk.safeParse(noMisconception).success).toBe(true);
  });

  it.each([
    ["an ID that is not notion/type-number", { ...valid, id: "chunk-17" }],
    ["an ID for another notion", { ...valid, id: "agents.memory/definition-1" }],
    ["an ID for another type", { ...valid, id: "agents.loop/example-1" }],
    ["an unknown type", { ...valid, type: "anecdote", id: "agents.loop/anecdote-1" }],
    ["an unknown source", { ...valid, source: "web" }],
    ["empty text", { ...valid, text: " " }],
    ["a missing section", { ...valid, section: undefined }],
  ])("rejects %s", (_, chunk) => {
    expect(Chunk.safeParse(chunk).success).toBe(false);
  });
});
