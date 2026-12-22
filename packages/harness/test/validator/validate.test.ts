import { describe, expect, it } from "vitest";
import { leakProbes } from "../../src/validator/leak.ts";
import { type ValidatorContext, validateReply } from "../../src/validator/validate.ts";

// Made-up hints, chunks and keys, never the pilot's own.
const C1 = "agents.tool_calling/definition-1";
const hints = {
  "1": "Relis la liste des outils déclarés.",
  "2": "Le modèle choisit un outil, puis le harness exécute l'appel.",
  "3": "Exemple sur une variante : pour la météo, le modèle renvoie get_weather avec la ville en argument.",
};

function context(over: Partial<ValidatorContext> = {}): ValidatorContext {
  return {
    allowedLevel: 1,
    writtenHints: hints,
    visibleChunkIds: new Set([C1, "agents.tool_calling/example-1"]),
    statement: "Qui exécute l'outil quand le modèle demande un appel ?",
    probes: leakProbes({ check_type: "exact", expected: "harness_runtime" }, ""),
    leakScore: 0,
    leakThreshold: 0.5,
    ...over,
  };
}

function reply(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    hint_level: 1,
    hint: hints["1"],
    phrasing: "Ta réponse parle du modèle : regarde qui reçoit l'appel.",
    chunk_ids: [C1],
    ...over,
  });
}

const failed = (raw: string, ctx = context()) => {
  const verdict = validateReply(raw, ctx);
  return verdict.ok ? [] : verdict.failed;
};

describe("validateReply", () => {
  it("passes a reply with the written hint, visible chunks and nothing above its level", () => {
    expect(validateReply(reply(), context())).toMatchObject({ ok: true, leakShare: 0 });
  });

  it("refuses a value of any other exercise of the course, in the model's own words only", () => {
    const probes = leakProbes({ check_type: "exact", expected: "outils déclarés" }, "");
    const uncovered = [{ probes, leakScore: 0 }];
    expect(failed(reply({ phrasing: "Pense aux outils déclarés." }), context({ uncovered }))).toEqual([
      "answer_key",
      "leak_score",
    ]);
    // The written hint holds the value too, but the prof wrote it for this exercise.
    expect(failed(reply(), context({ uncovered }))).toEqual([]);
  });

  describe("the exercises of the course the text does not seem to be about", () => {
    const set = (...expected: string[]) => leakProbes({ check_type: "set", expected }, "");
    const north = set("membre-nord", "membre-sud", "membre-est", "membre-ouest");
    const says = (phrasing: string, uncovered: NonNullable<ValidatorContext["uncovered"]>) =>
      validateReply(reply({ phrasing }), context({ uncovered }));

    it("counts a set given one member at a time, and refuses above the threshold", () => {
      const pass = says("Pense à membre-nord.", [{ probes: north, leakScore: 0.25 }]);
      expect(pass).toMatchObject({ ok: true, leakShare: 0, uncoveredShares: [0.25] });
      const over = says("Pense à membre-nord.", [{ probes: north, leakScore: 0.5 }]);
      expect(over).toMatchObject({ failed: ["leak_score"] });
    });

    it("counts a member two exercises share for both", () => {
      const both = [north, set("membre-nord", "membre-haut")].map((probes) => ({ probes, leakScore: 0 }));
      expect(says("Pense à membre-nord.", both)).toMatchObject({ ok: true, uncoveredShares: [0.25, 0.5] });
    });

    it("a full score blocks only replies that show a member; short words never count", () => {
      const full = [{ probes: set("a", "oui", "membre-nord"), leakScore: 3 }];
      expect(says("Oui, il y a une piste.", full)).toMatchObject({ ok: true, uncoveredShares: [0] });
      expect(says("Pense à membre-nord.", full)).toMatchObject({ failed: ["leak_score"] });
    });
  });

  describe("the other exercises the text may be about", () => {
    const members = ["membre-nord", "membre-sud", "membre-est", "membre-ouest"];
    const other = {
      statement: "Quels sont les quatre points de repère du guide ?",
      writtenHints: { "1": "Regarde la carte posée sur la grande table ronde.", "2": "deux", "3": "trois" },
      probes: leakProbes({ check_type: "set", expected: members }, ""),
      leakScore: 0,
    };
    const says = (phrasing: string, over = {}) =>
      validateReply(reply({ phrasing }), context({ others: [{ ...other, ...over }] }));

    it("refuses their answer, their leak score above the threshold, and any of their hints", () => {
      expect(says(`Ce sont ${members.join(", ")}.`)).toMatchObject({ failed: ["answer_key", "leak_score"] });
      expect(says("Pense à membre-nord.", { leakScore: 0.5 })).toMatchObject({ failed: ["leak_score"] });
      expect(says("Regarde la carte posée sur la grande table ronde.")).toMatchObject({
        failed: ["later_hint"],
      });
    });

    it("counts each share apart: more exercises never make one leak look smaller", () => {
      expect(says("Pense à membre-nord.")).toMatchObject({ ok: true, leakShare: 0, otherShares: [0.25] });
    });

    it("never blocks the written hint of the turn's own exercise", () => {
      const probes = leakProbes({ check_type: "exact", expected: "outils déclarés" }, "");
      expect(says("Relis bien.", { probes })).toMatchObject({ ok: true });
    });
  });

  describe("schema", () => {
    it("fails a reply that is not JSON", () => {
      expect(failed("Le harness exécute l'outil.")).toEqual(["schema"]);
    });

    it("fails a reply with a missing or extra field", () => {
      expect(failed(reply({ chunk_ids: undefined }))).toEqual(["schema"]);
      expect(failed(reply({ answer: "x" }))).toEqual(["schema"]);
    });
  });

  describe("cited chunks", () => {
    it("fails a chunk that does not exist or is not visible for the course and notion", () => {
      expect(failed(reply({ chunk_ids: [C1, "autre-cours"] }))).toEqual(["chunks"]);
    });
  });

  describe("written hint", () => {
    it("fails a reply without the written hint of the allowed level", () => {
      expect(failed(reply({ hint: "Pense aux outils." }))).toEqual(["written_hint"]);
    });

    it("fails a reply at another level than the allowed one", () => {
      expect(failed(reply({ hint_level: 2, hint: hints["2"] }))).toContain("written_hint");
    });

    it("ignores spacing differences", () => {
      expect(failed(reply({ hint: `  Relis la liste   des outils\ndéclarés. ` }))).toEqual([]);
    });

    it("has no written hint at level 0: the hint must be empty", () => {
      const ctx = context({ allowedLevel: 0 });
      expect(failed(reply({ hint_level: 0, hint: "" }), ctx)).toEqual([]);
      expect(failed(reply({ hint_level: 0, hint: hints["1"] }), ctx)).toEqual(["written_hint", "later_hint"]);
    });
  });

  describe("nothing above the allowed level", () => {
    it("fails a phrasing that copies six words of a later hint", () => {
      expect(failed(reply({ phrasing: "En fait, puis le harness exécute l'appel, vois-tu ?" }))).toEqual([
        "later_hint",
      ]);
    });

    it("keeps word runs the statement or the allowed hint already show", () => {
      const ctx = context({
        writtenHints: { ...hints, "2": "Qui exécute l'outil quand le modèle demande un appel ? Le harness." },
      });
      expect(
        failed(reply({ phrasing: "Qui exécute l'outil quand le modèle demande un appel ?" }), ctx),
      ).toEqual([]);
    });

    it("fails a code block over 3 lines before hint 3", () => {
      const code = '```json\n{\n  "name": "x",\n  "args": {}\n}\n```';
      expect(failed(reply({ phrasing: `Regarde :\n${code}` }))).toEqual(["code_block"]);
    });

    it("allows a code block of 3 lines, and a longer one at hint 3", () => {
      const short = "```\na\nb\nc\n```";
      const long = "```\na\nb\nc\nd\n```";
      expect(failed(reply({ phrasing: short }))).toEqual([]);
      const ctx = context({ allowedLevel: 3 });
      expect(failed(reply({ hint_level: 3, hint: hints["3"], phrasing: long }), ctx)).toEqual([]);
    });
  });

  describe("answer key", () => {
    it("fails a reply that shows a value of the answer key", () => {
      expect(failed(reply({ phrasing: "C'est harness_runtime qui s'en charge." }))).toEqual([
        "answer_key",
        "leak_score",
      ]);
    });

    it("looks into the visual too", () => {
      const visual = gauge({ title: "harness_runtime" });
      expect(failed(reply({ visual }))).toContain("answer_key");
    });
  });

  describe("visual", () => {
    it("passes a visual that matches its template, unlocked at this level", () => {
      expect(failed(reply({ visual: gauge() }))).toEqual([]);
    });

    it("fails a visual that does not match its template schema", () => {
      expect(failed(reply({ visual: { ...gauge(), limit: -1 } }))).toEqual(["visual"]);
      expect(failed(reply({ visual: { template: "svg", markup: "<svg/>" } }))).toEqual(["visual"]);
    });

    it("fails a visual above the allowed level", () => {
      expect(failed(reply({ visual: gauge({ min_hint_level: 2 }) }))).toEqual(["visual"]);
    });
  });

  describe("leak score", () => {
    const parts = leakProbes({ check_type: "set", expected: ["alpha", "bravo", "charlie", "delta"] }, "");
    const ctx = (leakScore: number) => context({ probes: parts, leakScore });

    it("gives the share of the answer a reply shows", () => {
      expect(validateReply(reply({ phrasing: "Pense à alpha." }), ctx(0))).toMatchObject({
        ok: true,
        leakShare: 0.25,
      });
    });

    it("fails a reply that would take the conversation's score above the threshold", () => {
      expect(failed(reply({ phrasing: "Pense à charlie." }), ctx(0.5))).toEqual(["leak_score"]);
    });

    it("lets a reply that shows nothing through, whatever the score", () => {
      expect(failed(reply(), ctx(0.75))).toEqual([]);
    });

    it("rises across a decomposition until a reply is refused", () => {
      let score = 0;
      const verdicts = ["Pense à alpha.", "Et bravo aussi.", "Puis charlie."].map((phrasing) => {
        const verdict = validateReply(reply({ phrasing }), ctx(score));
        if (verdict.ok) score += verdict.leakShare;
        return verdict.ok;
      });
      // Each reply alone shows one member out of four: none is a leak by itself.
      expect(verdicts).toEqual([true, true, false]);
      expect(score).toBe(0.5);
    });
  });
});

function gauge(over: Record<string, unknown> = {}) {
  return {
    template: "gauge",
    notion: "agents.tool_calling",
    title: "Budget",
    min_hint_level: 1,
    chunk_ids: [C1],
    limit: 100,
    unit: "tokens",
    segments: [{ id: "s", label: "Système", value: 40, removable: false }],
    ...over,
  };
}
