// Exercise matching by code on made-up statements. Thresholds are a starting point (#49 checks real paraphrases).
import { describe, expect, it } from "vitest";
import { matchByCode, mentionedByCode } from "../../src/turn/match.ts";

const statements = new Map([
  ["E1", "Une pompe remplit une citerne de 900 litres en 3 heures. Quel est son débit par minute ?"],
  ["E12", "Classez ces métaux par densité croissante : plomb, aluminium, cuivre, argent."],
]);
const corpus = [...statements.values(), "Le débit est un volume par unité de temps.", "La densité compare."];
const match = (text: string, current: string | null = null) => matchByCode(text, current, statements, corpus);

describe("mentionedByCode", () => {
  const all = (text: string) => mentionedByCode(text, statements, corpus).sort();
  const [pump, metals] = [...statements.values()];

  it.each([
    ["an ID next to another exercise's statement", `E12 ${pump}`, ["E1", "E12"]],
    ["two statements", `${pump} ${metals}`, ["E1", "E12"]],
    [
      "a statement lost in other words",
      `Bonjour, voici un très long message sur ma journée, mon chat, la météo, le bus, la cantine : ${pump} ${metals}`,
      ["E1", "E12"],
    ],
    ["the best match, even when not sure", "C'est quoi un débit ?", ["E1"]],
    ["an exercise called by its number", "et l'exercice 12 ?", ["E12"]],
    ["a part of an exercise", "e1b stp", ["E1"]],
    ["nothing the course has", "Which one is heavier?", []],
  ])("finds %s", (_, text, ids) => expect(all(text)).toEqual(ids));
});

describe("matchByCode", () => {
  it.each([
    ["Aide-moi pour E1", "E1"],
    ["un indice pour e12 stp", "E12"],
    ["Ma pompe remplit une citerne de 900 litres, en 3 heures : quel débit ?", "E1"],
    ["Mets dans l'ordre de densité plomb, cuivre, aluminium et argent", "E12"],
  ])("%s → %s", (text, id) => expect(match(text)).toBe(id));

  it.each(["C'est quoi un débit ?", "Explique-moi les jointures SQL", "Which metal is heavier?", ""])(
    "is uncertain about %s",
    (text) => expect(match(text)).toBeNull(),
  );

  it("moves to another exercise only when sure, and keeps the current one when the text names it", () => {
    expect(match("Mets dans l'ordre de densité plomb, cuivre, aluminium et argent", "E1")).toBe("E12");
    expect(match("C'est quoi un débit ?", "E12")).toBe("E12");
    expect(match("E1, c'est comme E12 ?", "E12")).toBe("E12");
  });
});
