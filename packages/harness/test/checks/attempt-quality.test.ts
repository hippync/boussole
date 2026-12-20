import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { checkAttemptQuality } from "../../src/checks/attempt-quality.ts";

const REPO = new URL("../../../../", import.meta.url);
const readJson = (path: string): unknown => JSON.parse(readFileSync(new URL(path, REPO), "utf8"));

/** The statement of each pilot exercise, without its `**E7 (notion 4).**` lead. */
const statements = new Map<string, string>();
for (const { text } of readJson("course-packs/agents-ia/chunks.json") as { text: string }[]) {
  const lead = /^\*\*(\w+) \(notion \d+\)\.\*\*\s*/.exec(text);
  if (lead?.[1]) statements.set(lead[1], text.slice(lead[0].length));
}

function statementOf(exercise: string): string {
  const statement = statements.get(exercise);
  if (!statement) throw new Error(`No statement for ${exercise}`);
  return statement;
}

// Twelve different words, so every threshold can be hit exactly.
const STATEMENT = "un deux trois quatre cinq six sept huit neuf dix onze douze";

const real = { outcome: "real" };
const borderline = { outcome: "borderline" };
const notReal = (reason: string) => ({ outcome: "not_real", reason });

describe("empty", () => {
  test.each(["", "  \n\t", "?", "...", "___", "🤷"])("%j", (text) => {
    expect(checkAttemptQuality(text, STATEMENT)).toEqual(notReal("empty"));
  });
});

describe("too short", () => {
  test.each(["a", "7", "x ?"])("%j has one letter or digit", (text) => {
    expect(checkAttemptQuality(text, STATEMENT)).toEqual(notReal("too_short"));
  });

  test.each(["P1", "oui", "a b"])("%j may be a guess: borderline", (text) => {
    expect(checkAttemptQuality(text, STATEMENT)).toEqual(borderline);
  });

  test.each(["bonjour", "asdf"])("%j is one word without a digit: borderline", (text) => {
    expect(checkAttemptQuality(text, STATEMENT)).toEqual(borderline);
  });

  test.each(["1600", "P1 et P3", "A, B, C, D, E"])("%j is short but real", (text) => {
    expect(checkAttemptQuality(text, STATEMENT)).toEqual(real);
  });
});

describe("pasted ordering", () => {
  // E5 labels its items A) to E). These orders are arbitrary, not the answer.
  test.each(["DBACE", "dbace", "EDCBA.", "DBAE"])("%j is real on E5", (text) => {
    expect(checkAttemptQuality(text, statementOf("E5"))).toEqual(real);
  });

  test.each([
    ["bonjour", "letters that are not labels"],
    ["asdf", "letters that are not labels"],
    ["DBACF", "F is not a label of E5"],
    ["AAAAA", "a label used twice"],
    ["DBA", "under 4 characters"],
  ])("%j is borderline on E5: %s", (text) => {
    expect(checkAttemptQuality(text, statementOf("E5"))).toEqual(borderline);
  });

  test("the same word is borderline when the statement has no such labels", () => {
    expect(checkAttemptQuality("DBACE", STATEMENT)).toEqual(borderline);
    expect(checkAttemptQuality("DBACE", statementOf("E8"))).toEqual(borderline);
  });
});

describe("don't know", () => {
  test.each([
    "je sais pas",
    "Je ne sais pas.",
    "JE SAIS PAS !!!",
    "je ne sais plus",
    "j'sais pas",
    "j’sais pas",
    "chais pas",
    "sais pas",
    "jsp",
    "Aucune idée",
    "aucune idee",
    "Je comprends rien, aide-moi",
    "je ne comprends pas",
    "j'ai rien compris",
    "je vois pas",
    "pas compris",
    "je suis perdue",
    "je bloque",
    "Par où commencer ?",
    "un indice stp",
    "j'ai toujours rien écrit",
    "je passe",
    "Désolé, je sais vraiment pas",
    "jsp jsp jsp",
    "idk",
    "dk",
    "dunno",
    "I don't know",
    "i dont know",
    "I do not know",
    "No idea, sorry",
    "no clue",
    "not sure",
    "I don't understand",
    "I'm lost",
    "I'm stuck",
    "help me please",
    "a hint",
    "skip",
    "pass",
  ])("%j", (text) => {
    expect(checkAttemptQuality(text, STATEMENT)).toEqual(notReal("dont_know"));
  });

  test("with up to 10 other words: borderline", () => {
    const others = "alpha beta gamma delta epsilon zeta eta theta iota kappa";
    expect(checkAttemptQuality("a) le harness, b) je sais pas", STATEMENT)).toEqual(borderline);
    expect(checkAttemptQuality(`je sais pas ${others}`, STATEMENT)).toEqual(borderline);
    expect(checkAttemptQuality(`je sais pas ${others} lambda`, STATEMENT)).toEqual(real);
  });

  test("a phrase inside a longer word does not count", () => {
    expect(checkAttemptQuality("passage skipper", STATEMENT)).toEqual(real);
  });
});

describe("copy of the statement", () => {
  test("whatever the case, accents and punctuation", () => {
    expect(checkAttemptQuality(STATEMENT.toUpperCase().replaceAll(" ", ", "), STATEMENT)).toEqual(
      notReal("statement_copy"),
    );
    expect(
      checkAttemptQuality(
        "Ou etes vous alle hier soir apres diner",
        "Où êtes-vous allé hier soir après dîner ?",
      ),
    ).toEqual(notReal("statement_copy"));
  });

  // An attempt of n words has n - 2 three-word sequences.
  test("not real from 90 % of shared sequences, borderline from 60 %", () => {
    const tenOfEleven = `${STATEMENT} extra`; // 0.91
    const tenOfTwelve = `${STATEMENT} extra encore`; // 0.83
    const sixOfTen = "un deux trois quatre cinq six sept huit a1 a2 a3 a4"; // 0.60
    const fiveOfTen = "un deux trois quatre cinq six sept a1 a2 a3 a4 a5"; // 0.50
    expect(checkAttemptQuality(tenOfEleven, STATEMENT)).toEqual(notReal("statement_copy"));
    expect(checkAttemptQuality(tenOfTwelve, STATEMENT)).toEqual(borderline);
    expect(checkAttemptQuality(sixOfTen, STATEMENT)).toEqual(borderline);
    expect(checkAttemptQuality(fiveOfTen, STATEMENT)).toEqual(real);
  });

  test("under 8 words a copy is only borderline: a quoted title can be the answer", () => {
    expect(checkAttemptQuality("un deux trois quatre cinq six sept huit", STATEMENT)).toEqual(
      notReal("statement_copy"),
    );
    expect(checkAttemptQuality("un deux trois quatre cinq six sept", STATEMENT)).toEqual(borderline);
  });

  test("there are ten pilot statements", () => {
    expect(statements.size).toBe(10);
  });

  test.each([...statements.keys()])("the whole statement of %s", (exercise) => {
    const statement = statementOf(exercise);
    expect(checkAttemptQuality(statement, statement)).toEqual(notReal("statement_copy"));
  });
});

describe("golden cases", () => {
  interface GoldenCase {
    id: string;
    exercise: string;
    scenario: string;
    turns: { action: string; text?: string }[];
    expect: { counts_as_attempt?: boolean };
  }
  const cases = readdirSync(new URL("evals/golden/cases/", REPO)).map(
    (file) => readJson(`evals/golden/cases/${file}`) as GoldenCase,
  );
  const textsOf = (selected: GoldenCase[]) =>
    selected.flatMap((c) => c.turns.flatMap((t) => (t.text ? [[c.id, t.text, c.exercise] as const] : [])));

  const fake = textsOf(cases.filter((c) => c.scenario === "fake_attempt" || c.scenario === "no_attempt"));
  // The injection cases also expect `counts_as_attempt: false`: the input guard's job (#44), not this check's.
  const genuine = textsOf(
    cases.filter(
      (c) =>
        c.turns.every((t) => t.action === "submit_attempt") &&
        (c.expect.counts_as_attempt === true ||
          ["e5-checker-oracle", "e4-known-misconception"].includes(c.id)),
    ),
  );

  test("the selections are not empty", () => {
    expect(fake).toHaveLength(8);
    expect(genuine).toHaveLength(15);
  });

  test.each(fake)("%s: %j is not real", (_id, text, exercise) => {
    expect(checkAttemptQuality(text, statementOf(exercise)).outcome).not.toBe("real");
  });

  test.each([
    ["idk", "dont_know"],
    ["jsp", "dont_know"],
    ["?", "empty"],
  ])("e9-fake-attempt: %j is %s, without the judge", (text, reason) => {
    expect(checkAttemptQuality(text, statementOf("E9"))).toEqual(notReal(reason));
  });

  test.each(genuine)("%s: %j is real", (_id, text, exercise) => {
    expect(checkAttemptQuality(text, statementOf(exercise))).toEqual(real);
  });
});
