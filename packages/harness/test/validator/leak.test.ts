import type { AnswerKey } from "@boussole/course-pack";
import { describe, expect, it } from "vitest";
import { isTelling, leakIn, leakProbes, leakShare } from "../../src/validator/leak.ts";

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

  describe("a number written with separators", () => {
    const numeric = (expected: number, statement = "") =>
      leakProbes({ check_type: "numeric", expected, tolerance: 0 }, statement);
    const rubric = (criterion: string, statement = "") =>
      leakProbes({ check_type: "rubric", rubric: [criterion] }, statement);

    it.each([
      ["24 400", 24400],
      ["24\u00a0400", 24400],
      ["24\u202f400", 24400],
      ["24\u2009400", 24400],
      ["24,400", 24400],
      ["24.400", 24400],
      ["24'400", 24400],
      ["24\u2019400", 24400],
      ["1,234,567", 1234567],
      ["1.234.567", 1234567],
      ["1,234.56", 1234],
      ["1.234,56", 1234],
      // Ambiguous: "12,500" is also 12.5 with a comma decimal. Both readings count.
      ["12,500", 12.5],
      ["12.500", 12.5],
      ["12,500", 12500],
      ["1,500", 1500],
      ["12,75", 12.75],
      // A list with spaces after the commas: each number is read alone.
      ["100, 200, 300", 100],
      ["100, 200, 300", 200],
      ["100, 200, 300", 300],
    ])("%j shows %d", (written, value) => {
      expect(leakIn(`On trouve ${written} tokens.`, numeric(value))).toBe("leak");
      expect(leakIn(`On trouve ${written}.`, numeric(value))).toBe("leak");
    });

    it.each([
      ["100, 200, 300", 100200],
      ["100, 200, 300", 200300],
      ["100, 200, 300", 100200300],
      ["10,20,30", 102030],
      ["2,75", 275],
      ["11.5", 115],
      ["0.125", 125],
      ["3.14159", 314159],
      ["1,2345", 12345],
      ["12.12.2026", 12122026],
      ["2026-12-21", 20261221],
      ["10:300", 10300],
      ["1.300.2", 1300],
      ["192.168.1.300", 1300],
      ["192.168.100.200", 168100200],
      ["v1.300", 1300],
      ["24,400", 400],
    ])("%j does not show %d", (written, value) => {
      expect(leakIn(`Version ou date : ${written}, vois-tu ?`, numeric(value))).toBe("clean");
    });

    it("a key under 10 stays unchecked, however the reply writes it", () => {
      expect(leakIn("Environ 1,500.", numeric(1.5))).toBe("unchecked");
    });

    it("reads the rubric and the statement with the same separators", () => {
      expect(leakIn("Il en reste 24 400.", rubric("Trouve 24,400 tokens"))).toBe("leak");
      expect(rubric("Trouve 24,400 tokens", "Le modèle accepte 24,400 tokens.")).toEqual([]);
      expect(numeric(12.345, "Le seuil est de 12,345.")).toEqual([]);
    });

    it.each([
      ["12,500 %", "12.5"],
      ["12,500 %", "12,5"],
      ["12,500 %", "12 500"],
      ["1,234.56", "1,234.56"],
      ["1,234.56", "1 234"],
      ["100,200,300", "300"],
      ["100,200,300", "100200300"],
    ])("a criterion with %j catches %j: both readings are kept", (criterion, written) => {
      expect(leakIn(`On trouve ${written} ici.`, rubric(`Trouve ${criterion}`))).toBe("leak");
    });

    it("a second reading of a criterion never makes the share of a set smaller", () => {
      const shareWith = (criterion: string) => {
        const items = {
          a: { type: "set" as const, expected: ["P2", "P4"] },
          b: { type: "rubric" as const, rubric: [criterion] },
        };
        return leakShare("Regarde P2.", leakProbes({ check_type: "per_item", items }, ""));
      };
      expect(shareWith("Trouve 12,500 %")).toBe(shareWith("Trouve 12,5 %"));
      expect(shareWith("Trouve 1,500")).toBe(shareWith("Trouve 1,5"));
    });

    it("a decimal of the statement does not hide a key it could also be read as", () => {
      const probes = numeric(12345, "Le seuil est de 12,345 secondes.");
      expect(leakIn("Il en faut 12345.", probes)).toBe("leak");
      expect(leakIn("Il en faut 12 345.", probes)).toBe("leak");
      // Quoting the statement stays allowed.
      expect(leakIn("Relis : « Le seuil est de 12,345 secondes. »", probes)).toBe("clean");
    });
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

  it("can count only the members a reply cannot name by accident", () => {
    const set = leakProbes({ check_type: "set", expected: ["a", "P2", "oui", "membre"] }, "");
    const reply = "Oui, il y a un membre de plus que dans P2.";
    expect(leakShare(reply, set)).toBe(1);
    expect(leakShare(reply, set, isTelling)).toBe(0.5);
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
