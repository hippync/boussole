import { describe, expect, it } from "vitest";
import { leakProbes } from "../../src/validator/leak.ts";
import { FALLBACK_LEVEL_0, validateWithRetry } from "../../src/validator/run.ts";
import type { ValidatorContext } from "../../src/validator/validate.ts";

// Made-up hints and key, never the pilot's own. Model outputs are fixed: no model call.
const hints = {
  "1": "Relis la liste des outils.",
  "2": "Qui exécute l'appel ?",
  "3": "Exemple sur une variante.",
};
const ctx: ValidatorContext = {
  allowedLevel: 1,
  writtenHints: hints,
  visibleChunkIds: new Set(["c1"]),
  statement: "",
  probes: leakProbes({ check_type: "exact", expected: "harness_runtime" }, ""),
  leakScore: 0,
  leakThreshold: 0.5,
};
const good = JSON.stringify({
  hint_level: 1,
  hint: hints["1"],
  phrasing: "Regarde ta liste.",
  chunk_ids: ["c1"],
});
const leaky = JSON.stringify({
  hint_level: 1,
  hint: hints["1"],
  phrasing: "C'est harness_runtime.",
  chunk_ids: [],
});

/** A model stub that gives the outputs in order and counts its calls. */
function model(...outputs: string[]) {
  const stub = { calls: 0, generate: async () => outputs[stub.calls++] ?? "" };
  return stub;
}

describe("validateWithRetry", () => {
  it("shows a reply that passes, with one model call", async () => {
    const m = model(good);
    expect(await validateWithRetry(m.generate, ctx)).toMatchObject({ fallback: false, leakShare: 0 });
    expect(m.calls).toBe(1);
  });

  it("regenerates once when the first reply fails", async () => {
    const m = model(leaky, good);
    const result = await validateWithRetry(m.generate, ctx);
    expect(result).toMatchObject({ fallback: false, reply: { phrasing: "Regarde ta liste." } });
    expect(m.calls).toBe(2);
  });

  it("falls back to the written hint alone after two failures, flagged for review", async () => {
    const m = model(leaky, "pas du JSON");
    const result = await validateWithRetry(m.generate, ctx);
    expect(m.calls).toBe(2);
    expect(result).toEqual({
      fallback: true,
      needsReview: true,
      failed: ["answer_key", "leak_score", "schema"],
      leakShare: 0,
      reply: { hint_level: 1, hint: hints["1"], phrasing: "", chunk_ids: [] },
    });
    // The flag names checks only, never the rejected text.
    expect(JSON.stringify(result)).not.toContain("harness_runtime");
  });

  it("falls back to a fixed guiding question at level 0, which has no written hint", async () => {
    const result = await validateWithRetry(model("x", "y").generate, { ...ctx, allowedLevel: 0 });
    expect(result).toMatchObject({
      fallback: true,
      reply: { hint_level: 0, hint: "", phrasing: FALLBACK_LEVEL_0, chunk_ids: [] },
    });
  });
});
