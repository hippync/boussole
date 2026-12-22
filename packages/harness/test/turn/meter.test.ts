// The turn's meter: every call counted, none paid for once the time budget is spent.
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { answeringProvider, fakeProvider, type ModelProvider } from "../../src/loop/provider.ts";
import { turnMeter } from "../../src/turn/meter.ts";

const ask = async (p: ModelProvider) =>
  (
    await p.stream(p.model, { messages: [{ role: "user", content: "x", timestamp: 0 }] } as never, {})
  ).result();

describe("turnMeter", () => {
  it("sums calls and tokens over the model and the judge, and names both", async () => {
    const meter = turnMeter(5000);
    const model = meter.wrap({ ...answeringProvider(() => "a"), modelId: "m" }, "loop-9");
    const judge = meter.wrap({ ...answeringProvider(() => "b"), modelId: "j" }, "judge-9");
    const replies = [await ask(model), await ask(judge), await ask(model)];
    const tokens = replies.reduce((n, r) => n + r.usage.input + r.usage.output, 0);
    expect(meter.totals()).toEqual({ llmCalls: 3, tokens, model: "m+j", promptVersion: "loop-9+judge-9" });
    meter.stop();
  });

  it("names no model when none was called", () => {
    const meter = turnMeter(5000);
    expect(meter.totals()).toEqual({ llmCalls: 0, tokens: 0, model: null, promptVersion: null });
    meter.stop();
  });

  it("gives up at the budget, then refuses every call before it reaches the provider", async () => {
    let reached = 0;
    const meter = turnMeter(20);
    const provider = meter.wrap(
      answeringProvider(() => {
        reached++;
        return "a";
      }),
      "loop-9",
    );
    expect(await meter.within(new Promise<string>(() => {}))).toBeUndefined();
    await expect(ask(provider)).rejects.toThrow(/budget/);
    expect(reached).toBe(0);
    expect(meter.totals().llmCalls).toBe(0);
  });

  it("times each call and says how it ended, a call still running at the end of the budget as cut (#74)", async () => {
    const meter = turnMeter(150);
    const model = meter.wrap(
      answeringProvider(() => "a"),
      "loop-9",
    );
    const down = meter.wrap(
      answeringProvider(() => Promise.reject(new Error("x"))),
      "judge-9",
    );
    const slow = meter.wrap(
      answeringProvider(() => new Promise<string>(() => {})),
      "loop-9",
    );
    await ask(model);
    await ask(down);
    expect(meter.spent()).toBe(false);
    expect(await meter.within(ask(slow))).toBeUndefined();
    expect(meter.spent()).toBe(true);
    const calls = meter.calls();
    expect(calls.map(({ name, end }) => [name, end])).toEqual([
      ["loop-9", "stop"],
      ["judge-9", "error"],
      ["loop-9", "cut"],
    ]);
    for (const { ms } of calls) expect(ms).toBeGreaterThanOrEqual(0);
    expect(calls[2]?.ms).toBeGreaterThan(20);
  });

  it('calls one its caller aborted cut, as pi-ai answers it with "aborted" (#74)', async () => {
    const meter = turnMeter(5000);
    const aborted = fakeProvider([fauxAssistantMessage("", { stopReason: "aborted" })]);
    await ask(meter.wrap(aborted, "judge-9"));
    expect(meter.calls()).toMatchObject([{ name: "judge-9", end: "cut" }]);
    meter.stop();
  });

  it("times embeddings as calls of their own, never as model calls (#74)", async () => {
    const meter = turnMeter(50);
    expect(await meter.embed(async (t) => [t.length])("abc")).toEqual([3]);
    const failure = new Error("x");
    await expect(meter.embed(() => Promise.reject(failure))("a")).rejects.toBe(failure);
    void meter.embed(() => new Promise(() => {}))("a");
    await meter.within(new Promise(() => {}));
    expect(meter.calls().map(({ name, end }) => [name, end])).toEqual([
      ["embedding", "done"],
      ["embedding", "error"],
      ["embedding", "cut"],
    ]);
    expect(meter.totals()).toEqual({ llmCalls: 0, tokens: 0, model: null, promptVersion: null });
  });

  it("cuts a call already sent when the budget is spent, with or without the caller's own signal", async () => {
    const own = new AbortController();
    for (const options of [{}, { signal: own.signal }]) {
      const signals: (AbortSignal | undefined)[] = [];
      const inner = answeringProvider(() => "a");
      const meter = turnMeter(20);
      const provider = meter.wrap(
        { ...inner, stream: (m, c, o) => (signals.push(o?.signal), inner.stream(m, c, o)) },
        "loop-9",
      );
      await provider.stream(provider.model, { messages: [] } as never, options);
      expect(signals[0]?.aborted).toBe(false);
      await meter.within(new Promise(() => {}));
      expect(signals[0]?.aborted).toBe(true);
      expect(own.signal.aborted).toBe(false);
    }
  });
});
