// Our model interface (ADR 0014): the loop sees a model and a stream function, never a vendor SDK.
import type { StreamFn } from "@earendil-works/pi-agent-core";
import {
  type Api,
  createModels,
  fauxAssistantMessage,
  type FauxProviderHandle,
  type FauxResponseStep,
  fauxProvider,
  type Model,
  type Provider,
} from "@earendil-works/pi-ai";

/** Per model call. A reply is one or two sentences of JSON. */
export const MAX_OUTPUT_TOKENS = 512;

export interface ModelProvider {
  /** Recorded in the trace. */
  modelId: string;
  model: Model<Api>;
  stream: StreamFn;
}

/** Registers one pi-ai provider and streams through it with our fixed options; `extra` is provider-specific. */
export function piProvider(
  provider: Provider,
  model: Model<Api>,
  extra: { env?: Record<string, string> } = {},
): ModelProvider {
  const models = createModels();
  models.setProvider(provider);
  return {
    modelId: model.id,
    model,
    stream: (m, context, o) =>
      models.streamSimple(m, context, { ...o, ...extra, maxTokens: MAX_OUTPUT_TOKENS }),
  };
}

/**
 * Answers every call with `answer`, given the prompts it was sent. No network: for the tests and the eval run of the
 * whole turn, where the number of calls is not known in advance.
 */
export function answeringProvider(
  answer: (userMessage: string, systemPrompt: string) => string | Promise<string>,
): ModelProvider {
  const step: FauxResponseStep = async ({ messages }) => {
    provider.faux.appendResponses([step]);
    const textOf = (role: string) =>
      messages
        .flatMap((m) => (m.role === role ? [contentText((m as { content?: unknown }).content)] : []))
        .join("\n");
    return fauxAssistantMessage(await answer(textOf("user"), textOf("system")));
  };
  const provider = fakeProvider(Array.from({ length: 16 }, () => step));
  return provider;
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((c: { text?: string }) => c.text ?? "").join("");
}

/** Scripted replies, no network: for tests and CI, so `pnpm check` never calls AWS. */
export function fakeProvider(responses: FauxResponseStep[]): ModelProvider & { faux: FauxProviderHandle } {
  const faux = fauxProvider();
  faux.setResponses(responses);
  return { ...piProvider(faux.provider, faux.getModel()), faux };
}
