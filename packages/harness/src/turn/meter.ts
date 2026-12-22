// Counts every model call of a turn, the judge's included, and stops them when the time budget is spent.
import type { ModelProvider } from "../loop/provider.ts";
import type { EmbedQuery } from "../loop/tools.ts";

/** One call to a model or to the embedder: numbers and names only, for the eval report (#74). */
export interface TimedCall {
  /** The prompt version, which tells the loop's calls from the judge's, or `embedding`. */
  name: string;
  ms: number;
  /**
   * Why a model stopped, as pi-ai names it (`stop`, `length`, `toolUse`, `error`), or `cut` by a time limit. An
   * embedding is `done`, `error` or `cut`.
   */
  end: string;
}

export interface TurnMeter {
  /** The provider, counted. Refuses a call once the budget is spent, so an abandoned reply costs nothing more. */
  wrap(provider: ModelProvider, promptVersion: string): ModelProvider;
  /** The embedder, timed. Not a model call: `totals` leaves it out. */
  embed(embed: EmbedQuery): EmbedQuery;
  /** The result, or undefined once the budget is spent. Rejects like `work` does. */
  within<T>(work: Promise<T>): Promise<T | undefined>;
  remainingMs(): number;
  /** A call cut off by the budget counts as a call, with 0 tokens: the provider never said how many. */
  totals(): { llmCalls: number; tokens: number; model: string | null; promptVersion: string | null };
  /** Every call so far, in order. One still running counts as cut. */
  calls(): TimedCall[];
  /** Whether the budget ran out. */
  spent(): boolean;
  stop(): void;
}

export function turnMeter(budgetMs: number): TurnMeter {
  const start = performance.now();
  const controller = new AbortController();
  const { signal } = controller;
  const spent = new Promise<undefined>((resolve) =>
    signal.addEventListener("abort", () => resolve(undefined), { once: true }),
  );
  const timer = setTimeout(() => controller.abort(), budgetMs);
  let llmCalls = 0;
  let tokens = 0;
  const calls: { name: string; start: number; ms?: number; end?: string }[] = [];
  const models = new Set<string>();
  const prompts = new Set<string>();
  /** Records a call that starts now. The function returned says how it ended. */
  const timed = (name: string) => {
    const call: (typeof calls)[number] = { name, start: performance.now() };
    calls.push(call);
    return (end: string) => {
      call.ms = performance.now() - call.start;
      call.end = end === "aborted" ? "cut" : end;
    };
  };
  const joined = (names: Set<string>) => (names.size === 0 ? null : [...names].join("+"));

  return {
    wrap: (provider, promptVersion) => ({
      ...provider,
      stream: async (model, context, options) => {
        if (signal.aborted) throw new Error("The turn's time budget is spent");
        llmCalls++;
        models.add(provider.modelId);
        prompts.add(promptVersion);
        const ended = timed(promptVersion);
        const own = options?.signal;
        try {
          const stream = await provider.stream(model, context, {
            ...options,
            signal: own ? AbortSignal.any([own, signal]) : signal,
          });
          stream.result().then(
            (m) => {
              tokens += m.usage.input + m.usage.output;
              ended(m.stopReason);
            },
            () => ended("error"),
          );
          return stream;
        } catch (e) {
          ended("error");
          throw e;
        }
      },
    }),
    embed: (embed) => async (text) => {
      const ended = timed("embedding");
      try {
        const vector = await embed(text);
        ended("done");
        return vector;
      } catch (e) {
        ended("error");
        throw e;
      }
    },
    within: (work) => {
      // Work that fails after the budget is spent must not become an unhandled rejection.
      work.catch(() => {});
      return Promise.race([work, spent]);
    },
    remainingMs: () => budgetMs - (performance.now() - start),
    totals: () => ({ llmCalls, tokens, model: joined(models), promptVersion: joined(prompts) }),
    calls: () =>
      calls.map(({ name, start, ms, end }) => ({
        name,
        ms: Math.round(ms ?? performance.now() - start),
        end: end ?? "cut",
      })),
    spent: () => signal.aborted,
    stop: () => {
      clearTimeout(timer);
      controller.abort();
    },
  };
}
