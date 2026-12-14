import { describe, expect, it } from "vitest";
import { Feedback, WrittenHints } from "../src/index.ts";

describe("WrittenHints", () => {
  const valid = {
    "1": "Quels champs le schéma demande-t-il ?",
    "2": "Regardez les valeurs permises pour `unit`",
    "3": "Une `enum` n'accepte que ses valeurs exactes",
  };

  it("accepts one written hint per level, 1 to 3", () => {
    expect(WrittenHints.safeParse(valid).success).toBe(true);
  });

  it.each([
    ["a missing level", { "1": valid["1"], "3": valid["3"] }],
    ["an empty hint", { ...valid, "2": "" }],
    ["a level above 3", { ...valid, "4": "La réponse est fahrenheit" }],
    ["a level 0", { ...valid, "0": "Que demande l'énoncé ?" }],
  ])("rejects %s", (_, hints) => {
    expect(WrittenHints.safeParse(hints).success).toBe(false);
  });
});

describe("Feedback", () => {
  const valid = {
    notion: "agents.tool_calling",
    patterns: ["le modèle exécute get_weather"],
    text: "Ta réponse fait exécuter l'outil par le modèle.",
  };

  it("accepts feedback for a misconception", () => {
    expect(Feedback.safeParse(valid).success).toBe(true);
  });

  it.each([
    ["no patterns", { ...valid, patterns: [] }],
    ["an empty pattern", { ...valid, patterns: [""] }],
    ["empty text", { ...valid, text: "" }],
    ["a notion that is not a notion ID", { ...valid, notion: "Tool calling" }],
  ])("rejects %s", (_, feedback) => {
    expect(Feedback.safeParse(feedback).success).toBe(false);
  });
});
