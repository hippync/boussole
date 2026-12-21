// The answer checker (#40, ADR 0009): one function per check type, on made-up keys.
import type { AnswerKey, ItemCheck } from "@boussole/course-pack";
import { describe, expect, it } from "vitest";
import {
  checkAnswer,
  checkExact,
  checkJsonSchema,
  checkNumeric,
  checkOrderedList,
  checkPerItem,
  checkSet,
  splitItems,
} from "../../src/checks/answer-check.ts";

describe("checkExact", () => {
  it.each([
    ["the same text", "harnais", "harnais"],
    ["another case and accents", "Évaluateur", "evaluateur"],
    ["quotes, backticks and end punctuation", "`harnais`.", "harnais"],
    ["a leading article", "le harnais", "harnais"],
    ["an elided article", "l'orchestrateur", "orchestrateur"],
    ["the key, a comma and an explanation", "Oui, c'est tool_use et il reste des itérations.", "oui"],
    ["the key, a colon and an explanation", "Non : end_turn est la réponse finale", "non"],
    ["the key and an exclamation mark", "Oui !", "oui"],
    ["a key of several words", "Le serveur web, car il appelle l'API", "serveur web"],
  ])("accepts %s", (_, attempt, expected) => {
    expect(checkExact(expected, attempt)).toBe(true);
  });

  it.each([
    ["another answer", "non", "oui"],
    ["the key inside a longer word", "ouistiti", "oui"],
    ["the key later in the text", "Non, pas oui", "oui"],
    ["both answers with ou", "oui ou non", "oui"],
    ["both answers side by side", "oui non", "oui"],
    ["both answers with a slash", "oui / non", "oui"],
    ["the key followed by words without punctuation", "oui c'est tool_use", "oui"],
    ["an empty attempt", "", "oui"],
  ])("refuses %s", (_, attempt, expected) => {
    expect(checkExact(expected, attempt)).toBe(false);
  });
});

describe("checkSet", () => {
  const key = ["Q2", "Q4"];
  it.each([
    ["the same elements", "Q2, Q4"],
    ["another order", "Q4 et Q2"],
    ["other separators", "q4; q2"],
    ["one per line", "Q2\nQ4"],
  ])("accepts %s", (_, attempt) => {
    expect(checkSet(key, attempt)).toBe(true);
  });

  it.each([
    ["a missing element", "Q2"],
    ["an extra element", "Q2, Q4, Q5"],
    ["every element offered", "Q1, Q2, Q3, Q4, Q5"],
    ["an element twice", "Q2, Q2"],
    ["an empty attempt", ""],
  ])("refuses %s", (_, attempt) => {
    expect(checkSet(key, attempt)).toBe(false);
  });
});

describe("checkOrderedList", () => {
  const letters = ["C", "A", "B"];
  it.each([
    ["commas", "C, A, B"],
    ["arrows", "C -> A → B"],
    ["one compact word", "cab"],
    ["spaces", "C A B"],
    ["numbered lines", "1) C\n2) A\n3) B"],
  ])("accepts labels with %s", (_, attempt) => {
    expect(checkOrderedList(letters, attempt)).toBe(true);
  });

  it.each([
    ["another order", "A, C, B"],
    ["a missing label", "C, A"],
    ["an extra label", "C, A, B, D"],
    ["an empty attempt", ""],
  ])("refuses %s", (_, attempt) => {
    expect(checkOrderedList(letters, attempt)).toBe(false);
  });

  const blocks = ["question du client", "réponse du modèle", "résultat de l'outil"];
  it("compares blocks of several words, one per line, in the labels mode", () => {
    const attempt = "Question du client\nRéponse du modèle\nRésultat de l'outil";
    expect(checkOrderedList(blocks, attempt, "labels; the UI offers blocks")).toBe(true);
    expect(checkOrderedList(blocks, attempt.split("\n").reverse().join("\n"), "labels")).toBe(false);
  });

  it("refuses an unknown normalize mode", () => {
    expect(() => checkOrderedList(letters, "C, A, B", "phonetic")).toThrow(/normalize/);
  });
});

describe("checkNumeric", () => {
  const key = { expected: 2400, tolerance: 0, unit: "tokens" };
  it.each([
    ["the number", "2400"],
    ["the number with its unit", "2 400 tokens"],
    ["a no-break space and text around", "Elle dépasse de 2\u00a0400 tokens."],
    ["the number with the unit after an explanation with no number", "Non, de 2400"],
  ])("accepts %s", (_, attempt) => {
    expect(checkNumeric(key, attempt)).toBe(true);
  });

  it.each([
    ["another number", "2300"],
    ["another unit", "2400 ms"],
    ["no number", "beaucoup"],
  ])("refuses %s", (_, attempt) => {
    expect(checkNumeric(key, attempt)).toBe(false);
  });

  it("accepts a number within the tolerance, decimal comma included", () => {
    const loose = { expected: 1.5, tolerance: 0.1 };
    expect(checkNumeric(loose, "1,45")).toBe(true);
    expect(checkNumeric(loose, "1.7")).toBe(false);
  });

  it("prefers the number written with the key's unit", () => {
    expect(checkNumeric(key, "Total 34 400, donc 2 400 tokens de trop")).toBe(true);
  });

  it("reads a negative number", () => {
    expect(checkNumeric({ expected: -3, tolerance: 0 }, "−3 °C")).toBe(true);
  });
});

describe("checkJsonSchema", () => {
  const key = { city: "Gaspé", days: 2 };
  it.each([
    ["the same object", '{"city": "Gaspé", "days": 2}'],
    ["keys in another order, text around", 'Voici : {"days": 2, "city": "Gaspé"} et voilà'],
    ["a code fence", '```json\n{"city": "Gaspé", "days": 2}\n```'],
  ])("accepts %s", (_, attempt) => {
    expect(checkJsonSchema(key, attempt)).toBe(true);
  });

  it.each([
    ["another value", '{"city": "Rimouski", "days": 2}'],
    ["another case", '{"city": "gaspé", "days": 2}'],
    ["a missing key", '{"city": "Gaspé"}'],
    ["an extra key", '{"city": "Gaspé", "days": 2, "unit": "C"}'],
    ["a number as text", '{"city": "Gaspé", "days": "2"}'],
    ["invalid JSON", "{city: Gaspé}"],
    ["no JSON", "Gaspé, 2 jours"],
  ])("refuses %s", (_, attempt) => {
    expect(checkJsonSchema(key, attempt)).toBe(false);
  });
});

describe("splitItems", () => {
  it("cuts the text at the item labels", () => {
    expect(splitItems("a) Oui, bien sûr. b) Non. c) Peut-être", ["a", "b", "c"])).toEqual({
      a: "Oui, bien sûr.",
      b: "Non.",
      c: "Peut-être",
    });
  });

  it("reads sub-labels: numbers and names like S1", () => {
    const text = "a) (1) le modèle (2) le harnais b) S1 : workflow S2 : agent";
    expect(splitItems(text, ["a1", "a2", "b_S1", "b_S2"])).toEqual({
      a1: "le modèle",
      a2: "le harnais",
      b_S1: "workflow",
      b_S2: "agent",
    });
  });

  it("gives items with the same label the same part", () => {
    expect(splitItems("a) Non, de 400. b) autre", ["a_fits", "a_over"])).toEqual({
      a_fits: "Non, de 400.",
      a_over: "Non, de 400.",
    });
  });

  it("gives an empty part to a label the text lacks", () => {
    expect(splitItems("a) Oui", ["a", "b"])).toEqual({ a: "Oui", b: "" });
  });

  it("does not take a letter inside a word for a label", () => {
    expect(splitItems("a) data) oui b) non", ["a", "b"])).toEqual({ a: "data) oui", b: "non" });
  });
});

describe("checkPerItem", () => {
  const items = {
    a: { type: "exact", expected: "oui" },
    b: { type: "numeric", expected: 12, tolerance: 0 },
  } satisfies Record<string, ItemCheck>;

  it("is correct when every item is", () => {
    expect(checkPerItem(items, "a) Oui. b) 12")).toEqual({
      outcome: "correct",
      items: [
        { id: "a", outcome: "correct" },
        { id: "b", outcome: "correct" },
      ],
    });
  });

  it("is wrong when one item is, and says which", () => {
    expect(checkPerItem(items, "a) Oui. b) 13")).toEqual({
      outcome: "wrong",
      items: [
        { id: "a", outcome: "correct" },
        { id: "b", outcome: "wrong" },
      ],
    });
  });

  it("is wrong when an item is missing", () => {
    expect(checkPerItem(items, "a) Oui.").outcome).toBe("wrong");
  });

  it("needs the judge when the code items are right and a rubric item is left", () => {
    const withRubric = { ...items, c: { type: "rubric", rubric: ["Nomme une cause"] } } satisfies Record<
      string,
      ItemCheck
    >;
    expect(checkPerItem(withRubric, "a) oui b) 12 c) parce que")).toMatchObject({
      outcome: "needs_judge",
      items: [{ outcome: "correct" }, { outcome: "correct" }, { id: "c", outcome: "needs_judge" }],
    });
    expect(checkPerItem(withRubric, "a) non b) 12 c) parce que").outcome).toBe("wrong");
  });

  it("finds unlabelled items: a JSON object, then the text left after it", () => {
    const unlabelled = {
      input: { type: "json_schema", expected: { city: "Gaspé" }, schema: "meteo" },
      valid: { type: "exact", expected: "non" },
    } satisfies Record<string, ItemCheck>;
    expect(checkPerItem(unlabelled, '{"city": "Gaspé"} Non, il manque un champ.').outcome).toBe("correct");
    expect(checkPerItem(unlabelled, 'a) {"city": "Gaspé"} b) non').outcome).toBe("correct");
    expect(checkPerItem(unlabelled, '{"city": "Gaspé"} c\'est valide').outcome).toBe("wrong");
  });
});

describe("checkAnswer", () => {
  it.each<[string, AnswerKey, string]>([
    ["exact", { check_type: "exact", expected: "oui" }, "Oui"],
    ["set", { check_type: "set", expected: ["Q2", "Q4"] }, "Q4, Q2"],
    ["ordered_list", { check_type: "ordered_list", expected: ["B", "A"] }, "B, A"],
    ["numeric", { check_type: "numeric", expected: 7, tolerance: 0 }, "7"],
    ["json_schema", { check_type: "json_schema", expected: { n: 1 }, schema: "s" }, '{"n": 1}'],
  ])("grades a %s key", (_, key, attempt) => {
    expect(checkAnswer(key, attempt)).toEqual({ outcome: "correct" });
    expect(checkAnswer(key, "zzz")).toEqual({ outcome: "wrong" });
  });

  it("leaves a rubric key to the judge", () => {
    expect(checkAnswer({ check_type: "rubric", rubric: ["Nomme le risque"] }, "le risque")).toEqual({
      outcome: "needs_judge",
    });
  });

  it("grades a per_item key item by item", () => {
    const key: AnswerKey = { check_type: "per_item", items: { a: { type: "exact", expected: "oui" } } };
    expect(checkAnswer(key, "a) oui")).toEqual({
      outcome: "correct",
      items: [{ id: "a", outcome: "correct" }],
    });
  });

  it("never returns a key value", () => {
    const secret = "zorglub-7731";
    const keys: AnswerKey[] = [
      { check_type: "exact", expected: secret },
      { check_type: "set", expected: [secret, "other-1"] },
      { check_type: "ordered_list", expected: [secret, "other-1"] },
      { check_type: "numeric", expected: 987654, tolerance: 0, unit: "zorgs" },
      { check_type: "json_schema", expected: { field: secret }, schema: "s" },
      { check_type: "rubric", rubric: [secret] },
      {
        check_type: "per_item",
        items: {
          a: { type: "exact", expected: secret },
          b: { type: "numeric", expected: 987654, tolerance: 0 },
        },
      },
    ];
    for (const key of keys) {
      for (const attempt of ["", "a) rien b) 1", secret]) {
        const result = JSON.stringify(checkAnswer(key, attempt));
        expect(result).not.toContain("zorglub");
        expect(result).not.toContain("987654");
        expect(result).not.toContain("zorgs");
      }
    }
  });
});
