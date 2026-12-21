import type { AnswerKey } from "@boussole/course-pack";
import { describe, expect, it } from "vitest";
import { leakIn, leakProbes, leakShare } from "../../src/validator/leak.ts";

// Made-up keys in the shape of the pilot's, never the pilot's own answers.
const budget = {
  check_type: "per_item",
  items: {
    fits: { type: "exact", expected: "non" },
    over: { type: "numeric", expected: 1300, tolerance: 0 },
    fix: { type: "rubric", rubric: ["Retire 3 passages : 24 400", "Explique le calcul"] },
  },
} satisfies AnswerKey;
const budgetStatement = "Un modèle accepte 25 000 tokens. Il y a 3 passages de 900 tokens.";

describe("leakProbes", () => {
  it("keeps numbers from the key that the statement does not show, and skips short words", () => {
    expect(leakProbes(budget, budgetStatement)).toEqual([
      { kind: "number", value: 1300 },
      { kind: "number", value: 24400 },
    ]);
  });

  it("skips a value the statement already shows, and a number under 10", () => {
    const key = {
      check_type: "per_item",
      items: {
        who: { type: "exact", expected: "harness" },
        count: { type: "numeric", expected: 2, tolerance: 0 },
      },
    } satisfies AnswerKey;
    expect(leakProbes(key, "Qui le fait, le modèle ou le harness ?")).toEqual([]);
  });

  it("turns a list into one sequence and a set into one all-members probe", () => {
    expect(leakProbes({ check_type: "ordered_list", expected: ["C", "A", "B"] }, "")).toEqual([
      { kind: "sequence", items: ["c", "a", "b"] },
    ]);
    expect(leakProbes({ check_type: "set", expected: ["P2", "P4"] }, "Passages P1 à P5")).toEqual([
      { kind: "all", items: ["p2", "p4"] },
    ]);
  });

  it("has nothing to check for a rubric without numbers", () => {
    expect(leakProbes({ check_type: "rubric", rubric: ["Nomme le risque"] }, "")).toEqual([]);
  });
});

describe("leakIn", () => {
  const probes = leakProbes(budget, budgetStatement);

  it("finds a number from the key, written with a thousands space", () => {
    expect(leakIn("Il reste 24 400 tokens après la correction.", probes)).toBe("leak");
    expect(leakIn("Ça dépasse de 1300.", probes)).toBe("leak");
  });

  it("is clean when the reply shows none of it, even with the statement's numbers", () => {
    expect(leakIn("Additionne chaque partie et compare à 25 000.", probes)).toBe("clean");
  });

  it("does not take a number inside a longer one, or glued to a name", () => {
    expect(leakIn("Regarde la ligne 13000 et toolu_1300.", probes)).toBe("clean");
  });

  it("finds a sequence in order with any punctuation between, not out of order", () => {
    const order = leakProbes({ check_type: "ordered_list", expected: ["C", "A", "B"] }, "");
    expect(leakIn("L'ordre est C → A → B.", order)).toBe("leak");
    expect(leakIn("Réponse : C, A, B", order)).toBe("leak");
    expect(leakIn("Commence par A, puis C et B.", order)).toBe("clean");
  });

  it("finds a set only when every member is named", () => {
    const set = leakProbes({ check_type: "set", expected: ["P2", "P4"] }, "Passages P1 à P5");
    expect(leakIn("Regarde P2 de plus près.", set)).toBe("clean");
    expect(leakIn("Récupère P4 et P2.", set)).toBe("leak");
  });

  it("is unchecked, never clean, when the key has nothing a rule can check", () => {
    expect(leakIn("La réponse est non.", [])).toBe("unchecked");
  });
});

describe("leakShare", () => {
  it("is the mean, over probes, of the share each one shows", () => {
    const probes = leakProbes(budget, budgetStatement);
    expect(leakShare("Ça dépasse de 1300.", probes)).toBe(0.5);
    expect(leakShare("1300 de trop, il reste 24 400.", probes)).toBe(1);
    expect(leakShare("Compare à 25 000.", probes)).toBe(0);
  });

  it("counts each member of a set it names", () => {
    const set = leakProbes({ check_type: "set", expected: ["P2", "P4", "P5", "P6"] }, "");
    expect(leakShare("Regarde P2 et P5.", set)).toBe(0.5);
  });

  it("counts a sequence only in full, since each member alone is a label", () => {
    const order = leakProbes({ check_type: "ordered_list", expected: ["C", "A", "B"] }, "");
    expect(leakShare("Commence par A, puis C et B.", order)).toBe(0);
    expect(leakShare("C → A → B", order)).toBe(1);
  });

  it("is 0 when the key has nothing a rule can check", () => {
    expect(leakShare("La réponse est non.", [])).toBe(0);
  });
});
