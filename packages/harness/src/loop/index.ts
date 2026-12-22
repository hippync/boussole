// The Pi loop (ADRs 0002, 0003, 0008): one model run writes the sentences of a reply, with two tools at most.
// The caller chose the step and the hint level; the reply then goes through validateWithRetry (ADR 0006).
// No import of the answers store: the caller passes the one written hint the gate allows.
import { Agent } from "@earendil-works/pi-agent-core";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { z } from "zod";
import type { Reply } from "../validator/reply.ts";
import { type PromptInput, SYSTEM_PROMPTS, userMessage } from "./prompts.ts";
import type { ModelProvider } from "./provider.ts";
import { loopTools, type ToolDeps } from "./tools.ts";

/**
 * Tool calls per model run, unknown tools and invalid arguments included. A call past it does not run, and the run
 * ends once a model turn passes it.
 */
export const MAX_TOOL_CALLS = 3;
/** Model calls per run: the allowed tool calls one per turn, then the answer. The validator may retry once. */
export const MAX_MODEL_CALLS = MAX_TOOL_CALLS + 1;

export type LoopInput = PromptInput;

export interface LoopUsage {
  llmCalls: number;
  /** Input plus output tokens. */
  tokens: number;
}

/** What the model writes. Anything else it adds, such as a hint level, is dropped. */
const ModelOutput = z.object({ phrasing: z.string(), chunk_ids: z.array(z.string()) });

/**
 * `generate` is one model run returning the reply text for `validateWithRetry`: the model's phrasing and
 * chunk_ids, with the hint level and the written hint set by code. Any other output becomes an empty text, which the
 * validator fails on `schema`: refused text never leaves the loop. `usage` sums every run.
 */
export function replyGenerator(
  input: LoopInput,
  provider: ModelProvider,
  deps: ToolDeps,
): { generate: () => Promise<string>; usage: () => LoopUsage } {
  const usage: LoopUsage = { llmCalls: 0, tokens: 0 };

  const generate = async (): Promise<string> => {
    // Tool calls of the finished model turns; a call's place in the run is this plus its place in its turn.
    let earlierCalls = 0;
    let modelCalls = 0;
    const agent = new Agent({
      initialState: {
        systemPrompt: SYSTEM_PROMPTS[input.kind],
        model: provider.model,
        tools: loopTools(deps),
      },
      streamFn: provider.stream,
      // Unknown tools and invalid arguments never reach this hook, but they still take a place in the count.
      beforeToolCall: async ({ assistantMessage, toolCall }) =>
        earlierCalls + toolCallsOf(assistantMessage).indexOf(toolCall) >= MAX_TOOL_CALLS
          ? { block: true, reason: "Trop d'appels d'outils." }
          : undefined,
      finishTurn: async ({ message }) => {
        earlierCalls += toolCallsOf(message).length;
        modelCalls++;
        return earlierCalls > MAX_TOOL_CALLS || modelCalls >= MAX_MODEL_CALLS ? { action: "end" } : undefined;
      },
    });
    await agent.prompt(userMessage(input));

    const replies = agent.state.messages.filter((m): m is AssistantMessage => m.role === "assistant");
    for (const m of replies) {
      usage.llmCalls++;
      usage.tokens += m.usage.input + m.usage.output;
    }
    const last = replies.at(-1);
    if (last?.stopReason === "error" || last?.stopReason === "aborted")
      throw new Error(`Model call failed: ${last.errorMessage ?? last.stopReason}`);

    const text = (last?.content ?? []).flatMap((c) => (c.type === "text" ? [c.text] : [])).join("");
    const output = ModelOutput.safeParse(parseJson(text));
    if (!output.success || THINKING_TAG.test(output.data.phrasing)) return "";
    const reply: Reply = {
      hint_level: input.allowedLevel,
      hint: input.writtenHint,
      phrasing: output.data.phrasing,
      chunk_ids: output.data.chunk_ids,
    };
    return JSON.stringify(reply);
  };

  return { generate, usage: () => ({ ...usage }) };
}

function toolCallsOf(message: AssistantMessage) {
  return message.content.filter((c) => c.type === "toolCall");
}

/** A thinking tag in a sentence meant for the student: the model's thoughts would be shown. */
const THINKING_TAG = /<\s*\/?\s*thinking/i;
/** Nova Lite writes its thoughts in its text before the answer, and pi-ai has no option to stop it (#74). */
const LEADING_THINKING = /^\s*<thinking>[\s\S]*?<\/thinking>/i;

/**
 * Strict JSON, or strict JSON inside one ```json fence and nothing else. One thinking block at the very start is
 * dropped first, up to its first closing tag; an unclosed or second block, or one anywhere else, leaves text that is
 * not JSON.
 */
export function parseJson(text: string): unknown {
  const answer = text.replace(LEADING_THINKING, "");
  const fenced = /^\s*```(?:json)?\n([\s\S]*)\n```\s*$/.exec(answer);
  try {
    return JSON.parse(fenced?.[1] ?? answer);
  } catch {
    return undefined;
  }
}
