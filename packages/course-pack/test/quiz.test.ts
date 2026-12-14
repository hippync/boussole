import { describe, expect, it } from "vitest";
import { QuizAnswer, QuizQuestion } from "../src/index.ts";

describe("QuizQuestion", () => {
  const valid = {
    id: "q1",
    notion: "agents.tool_calling",
    text: "Pour un outil client, qui exécute get_weather ?",
    options: ["Le modèle", "L'application", "Le fournisseur du modèle"],
  };

  it("accepts a question with its options and no answer", () => {
    expect(QuizQuestion.safeParse(valid).success).toBe(true);
  });

  it.each([
    ["one option", { ...valid, options: ["Le modèle"] }],
    ["a duplicate option", { ...valid, options: ["Le modèle", "Le modèle"] }],
    ["« Je ne sais pas » as an option", { ...valid, options: ["Le modèle", "Je ne sais pas"] }],
    ["the correct option inside the question", { ...valid, correct: 1 }],
    ["empty text", { ...valid, text: "" }],
  ])("rejects %s", (_, question) => {
    expect(QuizQuestion.safeParse(question).success).toBe(false);
  });
});

describe("QuizAnswer", () => {
  const valid = { question: "q1", correct: 1, why: "Le modèle écrit une demande; l'application l'exécute." };

  it("accepts the correct option and its explanation", () => {
    expect(QuizAnswer.safeParse(valid).success).toBe(true);
  });

  it.each([
    ["a negative option index", { ...valid, correct: -1 }],
    ["an option given as text", { ...valid, correct: "L'application" }],
    ["no explanation", { ...valid, why: "" }],
  ])("rejects %s", (_, answer) => {
    expect(QuizAnswer.safeParse(answer).success).toBe(false);
  });
});
