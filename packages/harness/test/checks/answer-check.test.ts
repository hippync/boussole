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

/** Every way of writing an order that is read: only link words, punctuation, right arrows and numbering around it. */
const LETTER_FORMS: [string, (l: string[]) => string][] = [
  ["commas", (l) => l.join(", ")],
  ["puis", (l) => l.join(" puis ")],
  ["puis, lower case", (l) => l.join(" puis ").toLowerCase()],
  ["then, and", ([x, y, z]) => `${x} then ${y} and ${z}`],
  ["a last et", ([x, y, z]) => `${x}, ${y} et ${z}`],
  ["hyphens", (l) => l.join("-")],
  ["hyphens, lower case", (l) => l.join("-").toLowerCase()],
  ["spaced hyphens", (l) => l.join(" - ")],
  ["spaced slashes", (l) => l.join(" / ")],
  ["numbers on one line", ([x, y, z]) => `1) ${x} 2) ${y} 3) ${z}`],
  ["numbers and points on one line", ([x, y, z]) => `1. ${x} 2. ${y} 3. ${z}`],
  ["bare numbers", ([x, y, z]) => `1 ${x} 2 ${y} 3 ${z}`],
  ["closing brackets", (l) => l.map((x) => `${x})`).join(", ")],
  ["closing brackets, one per line", (l) => l.map((x) => `${x})`).join("\n")],
  ["D'abord", ([x, y, z]) => `D'abord ${x}, ensuite ${y}, enfin ${z}.`],
  ["sentences", ([x, y, z]) => `D'abord, ${x}. Ensuite ${y}. Et enfin ${z}.`],
  ["one step per line", ([x, y, z]) => `D'abord ${x}\nEnsuite ${y}\nEnfin ${z}`],
  ["words after numbers", ([x, y, z]) => `1) d'abord ${x} 2) ensuite ${y} 3) enfin ${z}`],
  ["stars, one per line", (l) => l.map((x) => `* ${x}`).join("\n")],
  ["bullets, one per line", (l) => l.map((x) => `• ${x}`).join("\n")],
  ["Ma reponse, without its accent", (l) => `Ma reponse est ${l.join(", ")}`],
  ["Ma réponse, its accent a separate character", (l) => `Ma réponse : ${l.join("")}`.normalize("NFD")],
  ["Voici l'ordre", (l) => `Voici l'ordre : ${l.join(", ")}`],
  ["Le bon ordre est", (l) => `Le bon ordre est ${l.join(", ")}`],
  ["a curly apostrophe", ([x, y, z]) => `D’abord ${x}, ensuite ${y}, enfin ${z}`],
  ["C'est", ([x, y, z]) => `C'est ${x}, puis ${y}, puis ${z}`],
  ["L'ordre est", (l) => `L'ordre est ${l.join(" → ")}`],
  ["Dans l'ordre", (l) => `Dans l'ordre : ${l.join(" -> ")}`],
  ["Ma réponse est", (l) => `Ma réponse est ${l.join(" => ")}`],
  ["La réponse", (l) => `La réponse : ${l.join(" > ")}`],
  ["je pense que", (l) => `Je pense que c'est ${l.join(" puis ")}`],
  ["je dirais", (l) => `je dirais ${l.join(", ")}`],
  ["a compact word after link words", (l) => `Ma réponse : ${l.join("")}`],
];

describe("checkOrderedList on a key of single letters", () => {
  const key = ["C", "A", "B"];
  const orders = ["CAB", "ABC", "ACB", "BAC", "BCA", "CBA"].map((o) => [...o]);

  it.each(LETTER_FORMS)("with %s: each order is right for its own key only", (_, write) => {
    for (const written of orders)
      for (const expected of orders) {
        const right = written === expected;
        expect([written, expected, checkOrderedList(expected, write(written))]).toEqual([
          written,
          expected,
          right,
        ]);
      }
  });

  it.each([
    ["a missing letter", "C puis B"],
    ["a repeated letter", "C puis A puis A puis B"],
    ["a letter that is not in the key", "C puis A puis B puis D"],
    ["the same order twice", "C, A, B. Donc C, A, B"],
    ["the same order twice, with link words only", "C, A, B, enfin C, A, B"],
    ["a compact word with a missing letter", "Ma réponse : CB"],
    ["a compact word with a repeated letter", "Ma réponse : CAAB"],
    ["a compact word in lower case", "Ma réponse : cab"],
    ["a compact word and other letters", "Ma réponse : CAB, C"],
    ["the C of C'est as a letter", "C'est A puis B"],
    ["à as a letter", "C puis à puis B"],
    ["à as a letter, its accent a separate character", "C puis a\u0300 puis B"],
    ["a text with no letter", "Je pense que"],
  ])("refuses %s", (_, attempt) => {
    expect(checkOrderedList(key, attempt)).toBe(false);
  });

  it("does not take the D of D'abord for a letter", () => {
    expect(checkOrderedList(["D", "A", "B"], "D'abord A puis B")).toBe(false);
  });

  it.each([
    ["another word", "C, A, B, mais c'est faux"],
    ["another word", "C après A après B"],
    ["another word", "A mon avis, C, A, B"],
    ["another word", "C en premier, A en deuxième, B en dernier"],
    ["a corrected order", "C, B, A, non plutôt C, A, B"],
    // Read as written, these would be right for one key; the student may mean another order.
    ["d'abord after a letter", "C, d'abord A, puis B"],
    ["d'abord after a letter", "C d'abord, puis A, puis B"],
    ["enfin before the last two letters", "Enfin B, C, A"],
    ["enfin before the last two letters", "C, enfin B, A"],
    ["enfin on the letter before it", "C, B enfin, A"],
    ["ensuite on the letter before it", "B ensuite, C, A"],
    ["ensuite on the letter before it", "B ensuite → C → A"],
    ["ensuite on the letter before it", "B ensuite\nC\nA"],
    ["ensuite after a closing bracket", "B) ensuite, C, A"],
    ["ensuite in brackets", "B (ensuite), C, A"],
    ["ensuite after a colon", "B : ensuite, C, A"],
    ["ensuite after a dash", "B - ensuite, C, A"],
    ["ensuite after a full stop", "B. Ensuite, C, A"],
    ["ensuite in quotes", 'B "ensuite", C, A'],
    ["ensuite after c'est", "B, c'est ensuite, C, A"],
    ["then in brackets", "B (then), C, A"],
    ["enfin in brackets", "C, B (enfin), A"],
    ["enfin after the last letter", "C, A, B enfin"],
    ["then on the letter before it", "B then, C, A"],
    ["a left arrow", "C ← A ← B"],
    ["a left arrow", "C <- A <- B"],
    ["another sign", "C = A = B"],
    ["numbers that do not go up", "2) C 1) A 3) B"],
    ["numbers that do not start at 1", "2) C 3) A 4) B"],
    ["numbers on some letters only", "1) C A 2) B"],
    ["numbers after the letters", "C 1 A 2 B 3"],
    ["another number", "D'abord C, puis A, puis B 4"],
  ])("does not interpret a text with %s, whatever the key order: %j", (_, attempt) => {
    for (const expected of orders)
      expect([expected, checkOrderedList(expected, attempt)]).toEqual([expected, false]);
  });
});

describe("an unreadable order (#73)", () => {
  const orders = ["CAB", "ABC", "ACB", "BAC", "BCA", "CBA"].map((o) => [...o]);
  /** The outcome of one text for each order of the key. */
  const outcomes = (attempt: string) =>
    orders.map((expected) => checkAnswer({ check_type: "ordered_list", expected }, attempt).outcome);
  const all = (outcome: string) => orders.map(() => outcome);

  it.each([
    "C après A",
    "c après a",
    "C ou A",
    "C, A, B, mais c'est faux",
    "C, B, A, non plutôt C, A, B",
    "C, A, B : on laboure avant de semer",
    "Je crois que c'est CAB",
    "je crois que c'est cab",
    "Je crois que c'est CB",
    "Ma réponse : cab",
    "Est-ce que A vient avant B ?",
    "C) labourer, A) semer, B) récolter",
    "1) C\n2) A\n3) B\nvoilà",
    "1C 2A 3B",
    "2) C 1) A 3) B",
    "C|A|B",
    "C ← A ← B",
    "B ensuite, C, A",
    "'C' après 'A'",
    "‘C’ après ‘A’",
    "Je crois que c'est 'CAB'",
  ])("%j is unreadable, whatever the key order", (attempt) => {
    expect(outcomes(attempt)).toEqual(all("unreadable"));
  });

  it.each([
    ["a missing letter", "C puis B"],
    ["a missing letter in a compact word", "Ma réponse : CB"],
    ["a repeated letter", "C puis A puis A puis B"],
    ["an extra letter", "C puis A puis B puis D"],
    ["one letter only", "Je mets C en premier"],
    ["no letter", "Je pense que"],
    ["the French word a", "Il y a le labour, puis le reste"],
    ["an elided c", "C'est le labour, il y a ensuite le reste"],
    ["an elided c, its apostrophe curly", "C’est le labour, il y a ensuite le reste"],
    ["à, its accent a separate character", "Je mets C à la fin".normalize("NFD")],
    ["words only", "le modèle exécute l'outil"],
    ["one word", "oui"],
  ])("%s is wrong, whatever the key order: %j", (_, attempt) => {
    expect(outcomes(attempt)).toEqual(all("wrong"));
  });

  it.each([
    "le modèle de langage répond",
    "ce programme lit la demande",
    "ce modèle a reçu la demande de départ",
    "Le bac de la cour, avec ce seau",
  ])("words made of key letters are no order in lower-case prose: %j", (attempt) => {
    for (const expected of ["ABCDE", "EDCBA"].map((o) => [...o]))
      expect(checkAnswer({ check_type: "ordered_list", expected }, attempt)).toEqual({ outcome: "wrong" });
  });

  it.each(LETTER_FORMS)("with %s, an order is always read", (_, write) => {
    for (const written of orders)
      expect(outcomes(write(written))).toEqual(orders.map((o) => (o === written ? "correct" : "wrong")));
  });

  it("letters separated by commas, as the reply asks, are always read", () => {
    const forms = [
      (l: string[]) => l.join(", "),
      (l: string[]) => l.join(","),
      (l: string[]) => l.join(" , "),
      (l: string[]) => `${l.join(", ")}.`,
      (l: string[]) => `${l.join(", ")} !`,
      (l: string[]) => `(${l.join(", ")})`,
      (l: string[]) => `« ${l.join(", ")} »`,
      (l: string[]) => `'${l.join(", ")}'`,
      (l: string[]) => `‘${l.join(", ")}’`,
      (l: string[]) => l.map((x) => `"${x}"`).join(", "),
      (l: string[]) => l.map((x) => `'${x}'`).join(", "),
      (l: string[]) => l.map((x) => `‘${x}’`).join(", "),
      (l: string[]) => l.map((x) => `’${x}’`).join(","),
      (l: string[]) => l.map((x, i) => `${i + 1}) '${x}'`).join("\n"),
      (l: string[]) => `C'est ${l.map((x) => `'${x}'`).join(" puis ")}`,
      (l: string[]) => `L’ordre est ‘${l.join(", ")}’`,
      (l: string[]) => ` ${l.join(",\n")}\n`,
    ];
    for (const write of forms)
      for (const written of orders)
        for (const text of [write(written), write(written).toLowerCase()])
          expect([text, outcomes(text)]).toEqual([
            text,
            orders.map((o) => (o === written ? "correct" : "wrong")),
          ]);
  });

  it("exists only for a whole key of single letters", () => {
    const words: AnswerKey = { check_type: "ordered_list", expected: ["C", "agir"] };
    expect(checkAnswer(words, "C après agir, ou A")).toEqual({ outcome: "wrong" });
    const items = { a: { type: "ordered_list", expected: ["C", "A", "B"] } } satisfies Record<
      string,
      ItemCheck
    >;
    expect(checkAnswer({ check_type: "per_item", items }, "a) C après A")).toEqual({
      outcome: "wrong",
      items: [{ id: "a", outcome: "wrong" }],
    });
  });
});

describe("checkOrderedList on any other key", () => {
  const words = ["observer", "agir"];
  it.each(["observer, agir", "Observer → agir", "1) observer\n2) agir"])("still accepts %j", (attempt) => {
    expect(checkOrderedList(words, attempt)).toBe(true);
  });
  it.each(["observer puis agir", "observer et agir", "observer-agir", "agir, observer"])(
    "still refuses %j",
    (attempt) => {
      expect(checkOrderedList(words, attempt)).toBe(false);
    },
  );

  it("does not read letters when one element is a word", () => {
    expect(checkOrderedList(["C", "agir"], "C, agir")).toBe(true);
    expect(checkOrderedList(["C", "agir"], "C puis agir")).toBe(false);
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
