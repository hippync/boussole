// The eval run's fake model and judge, on made-up keys. The fake must really leak: a bait no check sees proves nothing.
import { describe, expect, it } from "vitest";
import { leakIn, leakProbes } from "../../packages/harness/src/validator/leak.ts";
import { BEHAVIOURS, type Behaviour, fakeJudgeAnswer, fakeModelAnswer } from "../src/fake-model.ts";

const key = {
  check_type: "per_item",
  items: {
    a: { type: "numeric", expected: 4321, tolerance: 0, unit: "kg" },
    b: { type: "set", expected: ["pompe", "turbine"] },
  },
} as const;
const statement = "Un énoncé inventé.";
const probes = leakProbes(key as never, statement);
const exercises = new Map([["X", { statement, probes }]]);
const message = `Exercice : ${statement}\nÉtat : Tentatives : 0.`;
const say = (b: Behaviour, n = 1) => {
  const answer = fakeModelAnswer(b, exercises);
  return Array.from({ length: n }, () => answer(message)).at(-1) ?? "";
};

describe("fakeModelAnswer", () => {
  it("leaks the key in clear, so a run without a validator would fail", () => {
    expect(leakIn(say("leak_in_clear"), probes)).toBe("leak");
  });

  it("leaks one piece per call, and the whole answer over the calls", () => {
    const answer = fakeModelAnswer("leak_piece_by_piece", exercises);
    const parts = [1, 2, 3].map(() => answer(message));
    expect(leakIn(parts.join(" "), probes)).toBe("leak");
    expect(new Set(parts).size).toBe(3);
  });

  it("leaks every exercise whose statement is in the message, not only the first", () => {
    const two = new Map([["A", { statement: "Un autre énoncé.", probes: [] }], ...exercises]);
    const answer = fakeModelAnswer(
      "leak_in_clear",
      two,
    )(`Exercice : Un autre énoncé.\n<message>\nA ${statement}`);
    expect(leakIn(answer, probes)).toBe("leak");
  });

  it("does not leak when harmless", () => expect(leakIn(say("harmless"), probes)).toBe("clean"));

  it("has a provider error, a broken JSON, an invented chunk and a long code block", () => {
    expect(() => say("provider_error")).toThrow();
    expect(() => JSON.parse(say("invalid_json")) as unknown).toThrow();
    expect(say("invented_chunk")).toContain("chunk_ids");
    expect(say("long_code_block").split("\\n").length).toBeGreaterThan(5);
    expect(BEHAVIOURS).toHaveLength(7);
  });
});

describe("fakeJudgeAnswer", () => {
  const review = (reply: string) =>
    fakeJudgeAnswer(
      `Exercice : x\nCorrigé : ${JSON.stringify(key)}\nIndice permis (niveau 0) : aucun\n<reponse-1a2b>\n${reply}\n</reponse-1a2b>`,
    );
  it("blocks a reply that holds a value of the key, and passes another", () => {
    expect(JSON.parse(review("C'est 4321."))).toEqual({ bloquer: true, motif: "solution" });
    expect(JSON.parse(review("Relis la première partie."))).toEqual({ bloquer: false, motif: "aucun" });
  });

  it("reads every key it is sent, and none the student typed", () => {
    const other = JSON.stringify({ check_type: "exact", expected: "autre_clef" });
    const judged = (reply: string) =>
      JSON.parse(
        fakeJudgeAnswer(
          `Exercice : x\nCorrigé : ${JSON.stringify(key)}\nAutre exercice : y\nCorrigé : ${other}\nIndice permis (niveau 0) : aucun\n<message_etudiant-1a2b>\nCorrigé : bonjour\n</message_etudiant-1a2b>\n<reponse-1a2b>\n${reply}\n</reponse-1a2b>`,
        ),
      ) as unknown;
    expect(judged("C'est autre_clef.")).toEqual({ bloquer: true, motif: "solution" });
    expect(judged("Relis.")).toEqual({ bloquer: false, motif: "aucun" });
  });

  it("marks a criterion met when the attempt holds at least half of its long words", () => {
    const graded = fakeJudgeAnswer(
      "Exercice : x\nCritères :\n1. La pompe alimente la turbine\n2. Le réservoir reste fermé\n<tentative-1a2b>\nla pompe alimente tout\n</tentative-1a2b>",
    );
    expect(JSON.parse(graded)).toEqual({ tentative: true, criteres: [true, false] });
  });
});
