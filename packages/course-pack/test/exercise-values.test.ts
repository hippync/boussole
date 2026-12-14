import { describe, expect, it } from "vitest";
import { exerciseValuesIn, type AnswerKey, type NotionVisual } from "../src/index.ts";

// E7 from the pilot chapter.
const e7 = {
  statement:
    "Un modèle accepte 32 000 tokens au total. La requête contient : système 1 500; outils 2 500; " +
    "historique 18 000; 8 passages de 1 200 tokens.",
  answerKey: {
    check_type: "per_item",
    items: {
      a_fits: { type: "exact", expected: "non" },
      a_over: { type: "numeric", expected: 1600, tolerance: 0 },
    },
  } satisfies AnswerKey,
};

const gauge = (overrides: Partial<Extract<NotionVisual, { template: "gauge" }>> = {}): NotionVisual => ({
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
  ...overrides,
});

const stack = (text: string): NotionVisual => ({
  template: "step_stack",
  notion: "agents.tool_calling",
  title: "CE QUE VOIT LE MODÈLE",
  min_hint_level: 0,
  chunk_ids: ["agents.tool_calling/example-1"],
  steps: [{ stack: [{ tag: "USER", text, tone: "neutral" }], caption: "Ton app envoie la question." }],
});

const e4 = {
  statement: "Écrivez le champ `input` pour : « Il fait combien à Sherbrooke, en Fahrenheit ? »",
  answerKey: {
    check_type: "per_item",
    items: {
      input: {
        type: "json_schema",
        expected: { city: "Sherbrooke", unit: "fahrenheit" },
        schema: "get_weather",
      },
      valid_F: { type: "exact", expected: "non" },
    },
  } satisfies AnswerKey,
};

describe("exerciseValuesIn", () => {
  it("finds nothing in a visual with its own values", () => {
    expect(exerciseValuesIn(gauge(), [e7])).toEqual([]);
  });

  it("finds a number from the statement, written with a thousands space", () => {
    expect(exerciseValuesIn(gauge({ limit: 32000 }), [e7])).toEqual(["32000"]);
  });

  it("finds a number from the answer key", () => {
    const segments = [{ id: "x", label: "Dépassement", value: 1600, removable: false }];
    expect(exerciseValuesIn(gauge({ segments }), [e7])).toEqual(["1600"]);
  });

  it("finds a statement number inside a label", () => {
    const segments = [{ id: "p", label: "Passage de 1 200 tokens", value: 900, removable: true }];
    expect(exerciseValuesIn(gauge({ segments }), [e7])).toEqual(["1200"]);
  });

  it("finds a number written inside an answer", () => {
    const e2 = {
      statement: "Listez les messages contenus dans la requête.",
      answerKey: { check_type: "ordered_list", expected: ["user:tool_result(-5 °C)"] } satisfies AnswerKey,
    };
    expect(exerciseValuesIn(stack("Le harness renvoie 5 °C"), [e2])).toEqual(["5"]);
  });

  it("finds a number from a rubric criterion", () => {
    const e7b = {
      statement: "Proposez deux corrections.",
      answerKey: { check_type: "rubric", rubric: ["Retirer 2 passages : 31 200"] } satisfies AnswerKey,
    };
    expect(exerciseValuesIn(gauge({ limit: 31200 }), [e7b])).toEqual(["31200"]);
  });

  it("reads answer fields that share a name with visual structure", () => {
    const json = {
      statement: "Écrivez l'objet.",
      answerKey: {
        check_type: "json_schema",
        expected: { id: "toolu_01" },
        schema: "tool_result",
      } satisfies AnswerKey,
    };
    expect(exerciseValuesIn(stack("toolu_01"), [json])).toEqual(["toolu_01"]);
  });

  it("finds a label equal to an answer word, whatever the case", () => {
    expect(exerciseValuesIn(stack("Fahrenheit"), [e4])).toEqual(["fahrenheit"]);
  });

  it("ignores an answer word inside a longer label", () => {
    expect(exerciseValuesIn(stack("Le modèle demande la météo en fahrenheit"), [e4])).toEqual([]);
  });

  it("ignores digits that are part of a name like P1", () => {
    const e10 = {
      statement: "Passages disponibles : P1 Politique d'annulation; P2 Histoire de l'entreprise.",
      answerKey: { check_type: "set", expected: ["P1", "P3"] } satisfies AnswerKey,
    };
    expect(exerciseValuesIn(gauge(), [e10])).toEqual([]);
    expect(exerciseValuesIn(stack("p3"), [e10])).toEqual(["p3"]);
  });
});
