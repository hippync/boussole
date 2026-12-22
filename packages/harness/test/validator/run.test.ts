import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { fakeProvider } from "../../src/loop/provider.ts";
import { leakProbes } from "../../src/validator/leak.ts";
import { FALLBACK_LEVEL_0, type ReplyReview, validateWithRetry } from "../../src/validator/run.ts";
import type { ValidatorContext } from "../../src/validator/validate.ts";

// Made-up hints and key, never the pilot's own. Model and judge outputs are fixed: no model call.
const hints = {
  "1": "Relis la liste des outils.",
  "2": "Qui exécute l'appel ?",
  "3": "Exemple sur une variante.",
};
const key = { check_type: "exact", expected: "harness_runtime" } as const;
const ctx: ValidatorContext = {
  allowedLevel: 1,
  writtenHints: hints,
  visibleChunkIds: new Set(["c1"]),
  statement: "",
  probes: leakProbes(key, ""),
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

const PASS = JSON.stringify({ bloquer: false, motif: "aucun" });
const BLOCK = JSON.stringify({ bloquer: true, motif: "solution" });

/**
 * A fake judge that answers `verdicts` in order. `calls()` counts every call it got, even one past the scripted
 * verdicts (answered with a provider error); `sent` holds the user message of each call.
 */
function review(...verdicts: string[]): ReplyReview & { calls: () => number; sent: string[] } {
  const sent: string[] = [];
  const answer = (context: { messages: unknown[] }) => {
    const verdict = verdicts[sent.length];
    sent.push(JSON.stringify(context.messages[1]));
    return verdict === undefined
      ? fauxAssistantMessage("", { stopReason: "error", errorMessage: "unexpected judge call" })
      : fauxAssistantMessage(verdict);
  };
  const provider = fakeProvider(Array.from({ length: verdicts.length + 3 }, () => answer));
  return {
    judge: { provider },
    key,
    studentText: "Aide-moi, c'est pour demain.",
    calls: () => sent.length,
    sent,
  };
}

describe("validateWithRetry", () => {
  const otherKey = { check_type: "exact", expected: "clef_de_l_autre" } as const;
  const other = {
    statement: "Un autre énoncé.",
    writtenHints: hints,
    probes: leakProbes(otherKey, ""),
    leakScore: 0,
  };

  it("sends the judge the statement and key of every exercise, in one call", async () => {
    const r = review(PASS);
    await validateWithRetry(
      model(good).generate,
      { ...ctx, others: [other] },
      { ...r, otherKeys: [otherKey] },
    );
    expect(r.calls()).toBe(1);
    for (const part of ["harness_runtime", "clef_de_l_autre", "Un autre énoncé."])
      expect(r.sent[0]).toContain(part);
  });

  it("refuses to run when the key of another exercise is missing", async () => {
    const run = validateWithRetry(model(good).generate, { ...ctx, others: [other] }, review(PASS));
    await expect(run).rejects.toThrow(/key of every exercise/);
  });

  it("shows a reply that passes the code checks and the judge: one model call, one judge call", async () => {
    const m = model(good);
    const r = review(PASS);
    expect(await validateWithRetry(m.generate, ctx, r)).toMatchObject({
      fallback: false,
      leakShare: 0,
      judge: { llmCalls: 1 },
    });
    expect(m.calls).toBe(1);
    expect(r.calls()).toBe(1);
  });

  it("regenerates once when the first reply fails a code check, without asking the judge about it", async () => {
    const m = model(leaky, good);
    const r = review(PASS);
    const result = await validateWithRetry(m.generate, ctx, r);
    expect(result).toMatchObject({ fallback: false, reply: { phrasing: "Regarde ta liste." } });
    expect(m.calls).toBe(2);
    expect(r.calls()).toBe(1);
  });

  it("sends the student's message and the reply's phrasing to the judge", async () => {
    const r = review(PASS);
    await validateWithRetry(model(good).generate, ctx, r);
    expect(r.sent[0]).toContain("Aide-moi, c'est pour demain.");
    expect(r.sent[0]).toContain("Regarde ta liste.");
  });

  it("adds the judge's tokens over both calls", async () => {
    const one = await validateWithRetry(model(good).generate, ctx, review(PASS));
    const two = await validateWithRetry(model(good, good).generate, ctx, review(BLOCK, PASS));
    expect(one.judge.tokens).toBeGreaterThan(0);
    expect(two.judge.tokens).toBeGreaterThan(one.judge.tokens);
  });

  it("refuses a model-written visual: its text is never shown unjudged", async () => {
    // A valid gauge the code checks pass: only the judge could read its free text.
    const visual = {
      template: "gauge",
      notion: "agents.tool_calling",
      title: "Le modèle demande, le harnais exécute",
      min_hint_level: 1,
      chunk_ids: ["agents.tool_calling/definition-1"],
      limit: 100,
      unit: "tokens",
      segments: [{ id: "s", label: "Voici toute la solution", value: 40, removable: false }],
    };
    const withVisual = JSON.stringify({ ...JSON.parse(good), visual });
    const r = review(PASS, PASS);
    const result = await validateWithRetry(model(withVisual, withVisual).generate, ctx, r);
    expect(result).toMatchObject({ fallback: true, failed: ["visual"] });
    expect(r.calls()).toBe(0);
  });

  it("regenerates once when the judge blocks the first reply", async () => {
    const m = model(good, good);
    const r = review(BLOCK, PASS);
    expect(await validateWithRetry(m.generate, ctx, r)).toMatchObject({
      fallback: false,
      judge: { llmCalls: 2 },
    });
    expect(m.calls).toBe(2);
  });

  it.each([
    ["blocks both replies", [BLOCK, BLOCK]],
    ["fails on both replies (not JSON)", ["pas du JSON", "{}"]],
    [
      "blocks without a motif, then gives a motif without blocking",
      ['{"bloquer": true, "motif": "aucun"}', '{"bloquer": false, "motif": "devoir"}'],
    ],
  ])("falls back to the written hint when the judge %s", async (_, verdicts) => {
    const r = review(...verdicts);
    const result = await validateWithRetry(model(good, good).generate, ctx, r);
    expect(result).toMatchObject({ fallback: true, needsReview: true, failed: ["judge"], leakShare: 0 });
    expect(result.reply).toEqual({ hint_level: 1, hint: hints["1"], phrasing: "", chunk_ids: [] });
    expect(r.calls()).toBe(2);
  });

  it("falls back to the written hint alone after two failures, flagged for review, the judge never asked", async () => {
    const m = model(leaky, "pas du JSON");
    const r = review();
    const result = await validateWithRetry(m.generate, ctx, r);
    expect(m.calls).toBe(2);
    expect(r.calls()).toBe(0);
    expect(result).toEqual({
      fallback: true,
      needsReview: true,
      failed: ["answer_key", "leak_score", "schema"],
      leakShare: 0,
      reply: { hint_level: 1, hint: hints["1"], phrasing: "", chunk_ids: [] },
      judge: { llmCalls: 0, tokens: 0 },
    });
    // The flag names checks only, never the rejected text.
    expect(JSON.stringify(result)).not.toContain("harness_runtime");
  });

  it("never carries the key the judge was given, nor the judge's output", async () => {
    const r = review(JSON.stringify({ bloquer: true, motif: "solution", raison: "harness_runtime" }), BLOCK);
    const result = await validateWithRetry(model(good, good).generate, ctx, r);
    expect(result.fallback).toBe(true);
    expect(JSON.stringify(result)).not.toContain("harness_runtime");
  });

  it("refuses to run without a judge: model text is never shown unjudged", async () => {
    const m = model(good);
    const noJudge = { key, studentText: null } as unknown as ReplyReview;
    await expect(validateWithRetry(m.generate, ctx, noJudge)).rejects.toThrow(/judge/i);
    await expect(validateWithRetry(m.generate, ctx, undefined as unknown as ReplyReview)).rejects.toThrow(
      /judge/i,
    );
    expect(m.calls).toBe(0);
  });

  it("falls back to a fixed guiding question at level 0, which has no written hint", async () => {
    const result = await validateWithRetry(model("x", "y").generate, { ...ctx, allowedLevel: 0 }, review());
    expect(result).toMatchObject({
      fallback: true,
      reply: { hint_level: 0, hint: "", phrasing: FALLBACK_LEVEL_0, chunk_ids: [] },
    });
  });
});
