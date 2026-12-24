// "Answer vs expected" (ADR 0023): built by code from the attempt and the key, from hint level 2 only.
import { AnswerKey, AnswerVsExpected } from "@boussole/course-pack";
import { describe, expect, it } from "vitest";
import { buildAnswerVsExpected } from "../../src/checks/answer-vs-expected.ts";

const json: AnswerKey = { check_type: "json_schema", expected: { city: "Gaspé", days: 2 }, schema: "meteo" };

describe("buildAnswerVsExpected", () => {
  it.each([0, 1])("gives nothing at hint level %i", (level) => {
    expect(buildAnswerVsExpected(json, '{"city": "Gaspé"}', level)).toBeNull();
  });

  it("gives nothing for a rubric key: there is no row to show", () => {
    expect(buildAnswerVsExpected({ check_type: "rubric", rubric: ["Nomme le risque"] }, "x", 2)).toBeNull();
  });

  it("shows one row per JSON field, with the student's value and the expected type", () => {
    expect(buildAnswerVsExpected(json, '{"city": "Gaspé", "days": "deux", "unit": "C"}', 2)).toEqual({
      template: "answer_vs_expected",
      title: "TA RÉPONSE VS L'ATTENDU",
      rows: [
        { field: "city", answer: '"Gaspé"', expected: "texte", ok: true },
        { field: "days", answer: '"deux"', expected: "nombre", ok: false },
        { field: "unit", answer: '"C"', expected: "absent", ok: false },
      ],
    });
  });

  it("shows a missing field with an empty answer, and a text with no JSON as one row", () => {
    expect(buildAnswerVsExpected(json, '{"city": "Gaspé"}', 2)?.rows[1]).toEqual({
      field: "days",
      answer: "",
      expected: "nombre",
      ok: false,
    });
    expect(buildAnswerVsExpected(json, "Gaspé", 3)?.rows).toEqual([
      { field: "JSON", answer: "Gaspé", expected: "un objet JSON", ok: false },
    ]);
  });

  // The last five are blank fillers, a joiner and a variation selector.
  it.each([
    ...["", "   ", "\t\n\u00a0", "\ufeff", "\u200b", "\0", "\ud800"],
    ...["\u3164", "\u115f", "\uffa0", "\u034f", "\ufe0f"],
  ])("labels a field whose name shows nothing on screen: %j", (name) => {
    const attempt = JSON.stringify({ [name]: 1 });
    const row = { field: "(champ sans nom)", answer: "1", expected: "absent", ok: false };
    expect(buildAnswerVsExpected(json, attempt, 2)?.rows[2]).toEqual(row);
    const perItem: AnswerKey = {
      check_type: "per_item",
      items: { a: { type: "json_schema", expected: { city: "Gaspé" }, schema: "meteo" } },
    };
    expect(buildAnswerVsExpected(perItem, `a) ${attempt}`, 2)?.rows[1]).toEqual({
      ...row,
      field: "a · (champ sans nom)",
    });
  });

  // The last three: a recent emoji, a visible format character and a private-use one.
  it.each(["🥕", "_", "my field", "\u{1f6d8}", "\u0600", "\ue000"])("keeps the visible name %j", (name) => {
    expect(buildAnswerVsExpected(json, JSON.stringify({ [name]: 1 }), 2)?.rows[2]?.field).toBe(name);
  });

  it("shows an expected field named constructor as missing when the student leaves it out", () => {
    const key: AnswerKey = {
      check_type: "json_schema",
      expected: { constructor: "Zoé" },
      schema: "chantier",
    };
    expect(buildAnswerVsExpected(key, '{"city": "Gaspé"}', 2)?.rows[0]).toEqual({
      field: "constructor",
      answer: "",
      expected: "texte",
      ok: false,
    });
  });

  it.each(["__proto__", "constructor", "toString"])("shows an unexpected %s as absent", (name) => {
    expect(buildAnswerVsExpected(json, `{"${name}": 1}`, 2)?.rows[2]).toEqual({
      field: name,
      answer: "1",
      expected: "absent",
      ok: false,
    });
  });

  it("shows an exact or numeric answer as one row; the numeric row names the unit", () => {
    expect(buildAnswerVsExpected({ check_type: "exact", expected: "oui" }, "Non.", 2)?.rows).toEqual([
      { field: "réponse", answer: "Non.", expected: "texte", ok: false },
    ]);
    const numeric: AnswerKey = { check_type: "numeric", expected: 12, tolerance: 0, unit: "tokens" };
    expect(buildAnswerVsExpected(numeric, "12 tokens", 2)?.rows).toEqual([
      { field: "réponse", answer: "12 tokens", expected: "nombre en tokens", ok: true },
    ]);
  });

  it("shows a set element by element, with the expected count", () => {
    const set: AnswerKey = { check_type: "set", expected: ["Q2", "Q4"] };
    expect(buildAnswerVsExpected(set, "Q2, Q5, Q7", 2)?.rows).toEqual([
      { field: "élément 1", answer: "Q2", expected: "2 éléments", ok: true },
      { field: "élément 2", answer: "Q5", expected: "2 éléments", ok: false },
      { field: "élément 3", answer: "Q7", expected: "2 éléments", ok: false },
    ]);
  });

  it("shows an ordered list position by position", () => {
    const list: AnswerKey = { check_type: "ordered_list", expected: ["C", "A", "B"] };
    expect(buildAnswerVsExpected(list, "C, B", 2)?.rows).toEqual([
      { field: "position 1", answer: "C", expected: "un élément", ok: true },
      { field: "position 2", answer: "B", expected: "un élément", ok: false },
      { field: "position 3", answer: "", expected: "un élément", ok: false },
    ]);
  });

  it("shows the letters read in a sentence, and an extra one as absent", () => {
    const list: AnswerKey = { check_type: "ordered_list", expected: ["C", "A", "B"] };
    const attempt = "D'abord C, puis B, puis A, puis B";
    expect(buildAnswerVsExpected(list, attempt, 1)).toBeNull();
    expect(buildAnswerVsExpected(list, attempt, 2)?.rows).toEqual([
      { field: "position 1", answer: "C", expected: "un élément", ok: true },
      { field: "position 2", answer: "B", expected: "un élément", ok: false },
      { field: "position 3", answer: "A", expected: "un élément", ok: false },
      { field: "position 4", answer: "B", expected: "absent", ok: false },
    ]);
  });

  it("shows the words as written when the order is not interpreted", () => {
    const list: AnswerKey = { check_type: "ordered_list", expected: ["C", "A", "B"] };
    expect(buildAnswerVsExpected(list, "C après A après B", 2)?.rows).toEqual([
      { field: "position 1", answer: "C", expected: "un élément", ok: true },
      { field: "position 2", answer: "après", expected: "un élément", ok: false },
      { field: "position 3", answer: "A", expected: "un élément", ok: false },
      { field: "position 4", answer: "après", expected: "absent", ok: false },
      { field: "position 5", answer: "B", expected: "absent", ok: false },
    ]);
  });

  it("shows a per_item key item by item and leaves rubric items out", () => {
    const key: AnswerKey = {
      check_type: "per_item",
      items: {
        a: { type: "exact", expected: "oui" },
        b: { type: "set", expected: ["Q2"] },
        c: { type: "rubric", rubric: ["Nomme une cause"] },
      },
    };
    expect(buildAnswerVsExpected(key, "a) oui b) Q3 c) parce que", 2)?.rows).toEqual([
      { field: "a", answer: "oui", expected: "texte", ok: true },
      { field: "b · élément 1", answer: "Q3", expected: "1 élément", ok: false },
    ]);
  });

  it("is valid against the AnswerVsExpected schema and shows no key value", () => {
    const secret = "zorglub-7731";
    const keys: AnswerKey[] = [
      { check_type: "exact", expected: secret },
      { check_type: "set", expected: [secret, "autre-8842"] },
      { check_type: "ordered_list", expected: [secret, "autre-8842"] },
      { check_type: "numeric", expected: 987654, tolerance: 0, unit: "tokens" },
      { check_type: "json_schema", expected: { champ: secret, n: 987654 }, schema: "s" },
      {
        check_type: "per_item",
        items: {
          a: { type: "exact", expected: secret },
          b: { type: "numeric", expected: 987654, tolerance: 0 },
        },
      },
    ];
    for (const key of keys) {
      for (const attempt of ["", "a) rien b) 1", '{"champ": "x"}', '{"": "x"}']) {
        const visual = buildAnswerVsExpected(key, attempt, 2);
        expect(AnswerVsExpected.safeParse(visual).success).toBe(true);
        const shown = JSON.stringify(visual);
        expect(shown).not.toContain("zorglub");
        expect(shown).not.toContain("autre-8842");
        expect(shown).not.toContain("987654");
      }
    }
  });
});
