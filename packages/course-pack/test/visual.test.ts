import { describe, expect, it } from "vitest";
import { AnswerVsExpected, NotionVisual } from "../src/index.ts";

const stepStack = {
  template: "step_stack",
  notion: "agents.tool_calling",
  title: "CE QUE VOIT LE MODÈLE, ÉTAPE PAR ÉTAPE",
  min_hint_level: 0,
  chunk_ids: ["agents.tool_calling/example-1"],
  steps: [
    {
      stack: [{ tag: "USER", text: "Quelle météo à Montréal ? + schéma de get_weather", tone: "accent" }],
      caption: "Ton app envoie la question et la liste des outils.",
    },
  ],
};

const gauge = {
  template: "gauge",
  notion: "agents.context_window",
  title: "BUDGET DE LA REQUÊTE",
  min_hint_level: 0,
  chunk_ids: ["agents.context_window/definition-1"],
  limit: 16000,
  unit: "tokens",
  segments: [
    { id: "s", label: "Instructions système", value: 1000, removable: false },
    { id: "p1", label: "Passage 1", value: 3000, removable: true },
  ],
};

const neutral = { tag: "ASSISTANT", text: "tool_use get_weather", tone: "neutral" };
const accent = { ...neutral, tone: "accent" };

describe("NotionVisual", () => {
  it.each([
    ["step stack", stepStack],
    ["gauge", gauge],
  ])("accepts a %s", (_, visual) => {
    expect(NotionVisual.safeParse(visual).success).toBe(true);
  });

  it.each([
    ["no min_hint_level", { ...gauge, min_hint_level: undefined }],
    ["a hint level above 3", { ...gauge, min_hint_level: 4 }],
    ["no cited chunks", { ...gauge, chunk_ids: [] }],
    ["a chunk ID that is not authored", { ...gauge, chunk_ids: ["chunk-17"] }],
    ["an answer_vs_expected (built by code)", { ...gauge, template: "answer_vs_expected" }],
    ["a step with two accents", { ...stepStack, steps: [{ stack: [accent, accent], caption: "x" }] }],
    ["an unknown tone", { ...stepStack, steps: [{ stack: [{ ...neutral, tone: "red" }], caption: "x" }] }],
    ["a step stack with no steps", { ...stepStack, steps: [] }],
    ["a gauge with no limit", { ...gauge, limit: 0 }],
    ["a negative segment", { ...gauge, segments: [{ ...gauge.segments[0], value: -1 }] }],
    [
      "two segments with one ID",
      { ...gauge, segments: [gauge.segments[0], { ...gauge.segments[1], id: "s" }] },
    ],
    ["a colour in the data", { ...gauge, colour: "#f00" }],
  ])("rejects %s", (_, visual) => {
    expect(NotionVisual.safeParse(visual).success).toBe(false);
  });
});

describe("AnswerVsExpected", () => {
  const valid = {
    template: "answer_vs_expected",
    title: "TA RÉPONSE VS LE SCHÉMA",
    rows: [{ field: "unit", answer: '"Fahrenheit"', expected: '"celsius" | "fahrenheit"', ok: false }],
  };

  it("accepts the shape the answer checker builds", () => {
    expect(AnswerVsExpected.safeParse(valid).success).toBe(true);
  });

  it.each([
    ["no rows", { ...valid, rows: [] }],
    ["a row without a verdict", { ...valid, rows: [{ field: "unit", answer: "F", expected: "x" }] }],
    ["another template", { ...valid, template: "gauge" }],
  ])("rejects %s", (_, visual) => {
    expect(AnswerVsExpected.safeParse(visual).success).toBe(false);
  });
});
