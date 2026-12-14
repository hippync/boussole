import { describe, expect, it } from "vitest";
import { Notion } from "../src/index.ts";

const valid = {
  id: "agents.loop",
  title: "La boucle d'agent",
  prerequisites: ["agents.model_vs_agent"],
  source: "hors_cours",
  misconceptions: ["plans_everything_upfront"],
  exercises: ["E2", "E3"],
  visual: "step_stack",
};

describe("Notion", () => {
  it("accepts a notion from the notion map", () => {
    expect(Notion.safeParse(valid).success).toBe(true);
    expect(Notion.safeParse({ ...valid, visual: null }).success).toBe(true);
  });

  it.each([
    ["an ID without a course prefix", { ...valid, id: "loop" }],
    ["an unknown source", { ...valid, source: "web" }],
    ["a missing source", { ...valid, source: undefined }],
    ["an empty title", { ...valid, title: "" }],
    ["a prerequisite that is not a notion ID", { ...valid, prerequisites: ["Loop"] }],
    ["itself as a prerequisite", { ...valid, prerequisites: ["agents.loop"] }],
    ["a misconception ID that is not snake_case", { ...valid, misconceptions: ["Plans everything"] }],
    ["a visual that is not authored", { ...valid, visual: "answer_vs_expected" }],
    ["an unknown field", { ...valid, colour: "red" }],
  ])("rejects %s", (_, notion) => {
    expect(Notion.safeParse(notion).success).toBe(false);
  });
});
