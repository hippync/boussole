// The Pi loop with the fake provider (ADRs 0002, 0003, 0008): no AWS call.
import { connect, env } from "@boussole/db";
import {
  type AssistantMessage,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
  type Message,
} from "@earendil-works/pi-ai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, dropCourse } from "../../../../test/fixtures.ts";
import { MAX_MODEL_CALLS, MAX_TOOL_CALLS, type LoopInput, replyGenerator } from "../../src/loop/index.ts";
import { SYSTEM_PROMPTS, userMessage } from "../../src/loop/prompts.ts";
import { fakeProvider } from "../../src/loop/provider.ts";
import { SEARCH_LIMIT, visibleChunkIds } from "../../src/loop/tools.ts";
import { Reply } from "../../src/validator/reply.ts";
import { validateWithRetry } from "../../src/validator/run.ts";
import type { ValidatorContext } from "../../src/validator/validate.ts";

const owner = connect(env("DATABASE_URL"));
const app = connect(env("APP_DATABASE_URL"));
let course: string;
let otherCourse: string;

/** Unit vectors: the query is `BEST`; `MID` is closer to it than `FAR`. */
const vector = (...head: number[]) => {
  const v = [...head, ...Array<number>(1024 - head.length).fill(0)];
  const norm = Math.hypot(...v);
  return `[${v.map((x) => x / norm).join(",")}]`;
};
const BEST = vector(1);
const MID = vector(1, 1);
const FAR = vector(0, 1);
const embed = async () => JSON.parse(BEST) as number[];

beforeAll(async () => {
  course = await createCourse(owner);
  otherCourse = await createCourse(owner);
  for (const c of [course, otherCourse])
    for (const n of ["n.one", "n.two"])
      await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions)
                  VALUES (${c}, ${n}, 'Notion', 'prof', '{}', '{}')`;
  const chunk = (c: string, id: string, notion: string, type: string, source: string, embedding: string) =>
    owner`INSERT INTO chunks (course_id, id, notion_id, type, source, section, text, embedding)
          VALUES (${c}, ${id}, ${notion}, ${type}, ${source}, 'Section', ${`Texte ${id}`}, ${embedding}::vector)`;
  await chunk(course, "visible-far", "n.one", "definition", "prof", FAR);
  await chunk(course, "visible-mid", "n.one", "mechanism", "hors_cours", MID);
  await chunk(course, "other-notion", "n.two", "definition", "prof", BEST);
  await chunk(course, "exercise", "n.one", "exercise", "prof", BEST);
  await chunk(course, "perso", "n.one", "definition", "perso", BEST);
  await chunk(otherCourse, "other-course", "n.one", "definition", "prof", BEST);
});
afterAll(async () => {
  await dropCourse(owner, course);
  await dropCourse(owner, otherCourse);
  await Promise.all([owner.end(), app.end()]);
});

const input: LoopInput = {
  kind: "phrasing",
  allowedLevel: 1,
  writtenHint: "Regarde qui exécute l'outil.",
  statement: "Qui exécute un appel d'outil ?",
  summary: { attempts: 1, hintLevel: 1, misconceptionsSeen: [] },
  attempt: "Le modèle l'exécute.",
};
const tools = () => ({ app, scope: { courseId: course, notionId: "n.one" }, embed });
const ctx: ValidatorContext = {
  allowedLevel: 1,
  writtenHints: {
    "1": input.writtenHint,
    "2": "Le harnais lit la demande.",
    "3": "Exemple sur une variante.",
  },
  visibleChunkIds: new Set(["visible-far", "visible-mid"]),
  statement: input.statement,
  probes: [],
  leakScore: 0,
  leakThreshold: 0.5,
};
/** A fake judge that lets every reply through. */
const review = () => ({
  judge: {
    provider: fakeProvider([0, 1].map(() => fauxAssistantMessage('{"bloquer": false, "motif": "aucun"}'))),
  },
  key: null,
  studentText: input.attempt,
});
const answer = (phrasing: string, chunkIds: string[] = []) =>
  fauxAssistantMessage([fauxText(JSON.stringify({ phrasing, chunk_ids: chunkIds }))]);

/** The text of every tool result the model was sent, in order. */
function toolResults(messages: Message[]): string[] {
  return messages.flatMap((m) =>
    m.role === "toolResult" ? m.content.flatMap((c) => (c.type === "text" ? [c.text] : [])) : [],
  );
}

describe("replyGenerator", () => {
  it("fills the hint level and the written hint from code; the model writes only phrasing and chunk_ids", async () => {
    const provider = fakeProvider([
      fauxAssistantMessage([
        fauxText(
          JSON.stringify({
            phrasing: "Relis ta phrase.",
            chunk_ids: ["visible-far"],
            hint_level: 3,
            hint: "x",
          }),
        ),
      ]),
    ]);
    const reply = Reply.parse(JSON.parse(await replyGenerator(input, provider, tools()).generate()));
    expect(reply).toEqual({
      hint_level: 1,
      hint: input.writtenHint,
      phrasing: "Relis ta phrase.",
      chunk_ids: ["visible-far"],
    });
  });

  it("sends the stable system prompt first, then one user message: no history", async () => {
    let sent: Message[] = [];
    const provider = fakeProvider([
      (context) => {
        sent = context.messages;
        return answer("Relis ta phrase.");
      },
    ]);
    await replyGenerator({ ...input, kind: "diagnosis" }, provider, tools()).generate();
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ role: "system", content: SYSTEM_PROMPTS.diagnosis });
    expect(sent[1]).toMatchObject({ role: "user" });
    expect(JSON.stringify(sent[1])).toContain(JSON.stringify(userMessage({ ...input, kind: "diagnosis" })));
  });

  it("goes through the validator: a bad reply is regenerated once, and usage counts both calls", async () => {
    const provider = fakeProvider([fauxAssistantMessage("pas du JSON"), answer("Relis ta phrase.")]);
    const generator = replyGenerator(input, provider, tools());
    const result = await validateWithRetry(generator.generate, ctx, review());
    expect(result.fallback).toBe(false);
    const { llmCalls, tokens } = generator.usage();
    expect(llmCalls).toBe(2);
    expect(tokens).toBeGreaterThan(0);
  });

  it("falls back to the written hint when both replies fail", async () => {
    const provider = fakeProvider([answer("Voir", ["inconnu"]), fauxAssistantMessage("rien")]);
    const result = await validateWithRetry(replyGenerator(input, provider, tools()).generate, ctx, review());
    expect(result).toMatchObject({ fallback: true, failed: ["chunks", "schema"] });
    expect(result.reply.hint).toBe(input.writtenHint);
  });

  it("accepts a reply inside one ```json fence, and nothing else around it", async () => {
    const json = JSON.stringify({ phrasing: "Relis ta phrase.", chunk_ids: [] });
    const fenced = fakeProvider([fauxAssistantMessage("```json\n" + json + "\n```")]);
    const reply = parseOrNull(await replyGenerator(input, fenced, tools()).generate());
    expect(Reply.safeParse(reply).success).toBe(true);
    for (const text of ["Voici :\n```json\n" + json + "\n```", "```json\n" + json + "\n```\n```\n{}\n```"]) {
      const loose = fakeProvider([fauxAssistantMessage(text)]);
      expect(parseOrNull(await replyGenerator(input, loose, tools()).generate())).toBeNull();
    }
  });

  describe(`limits: ${MAX_TOOL_CALLS} tool calls and ${MAX_MODEL_CALLS} model calls per run`, () => {
    /** search_notes calls that ran: each embeds its query once. */
    let searches = 0;
    const counted = () => ({
      ...tools(),
      embed: async () => {
        searches++;
        return embed();
      },
    });
    const toolUse = (calls: ReturnType<typeof fauxToolCall>[]) =>
      fauxAssistantMessage(calls, { stopReason: "toolUse" });
    const search = () => fauxToolCall("search_notes", { query: "x" });
    /** Twenty model turns of the same calls, then an answer: only the limits can stop it. */
    const run = async (calls: () => ReturnType<typeof fauxToolCall>[]) => {
      searches = 0;
      const provider = fakeProvider([...Array.from({ length: 20 }, () => toolUse(calls())), answer("Fin.")]);
      const generator = replyGenerator(input, provider, counted());
      const text = await generator.generate();
      return { text, llmCalls: generator.usage().llmCalls, pending: provider.faux.getPendingResponseCount() };
    };

    it.each([
      ["valid calls", () => [search()]],
      ["unknown tools", () => [fauxToolCall("get_hint", {})]],
      ["invalid arguments", () => [fauxToolCall("check_math", { expression: "1", extra: true })]],
    ])("ends the run once %s pass the limit", async (_, calls) => {
      const { text, llmCalls } = await run(calls);
      expect(llmCalls).toBe(MAX_TOOL_CALLS + 1);
      expect(llmCalls).toBeLessThanOrEqual(MAX_MODEL_CALLS);
      expect(Reply.safeParse(parseOrNull(text)).success).toBe(false);
      expect(searches).toBeLessThanOrEqual(MAX_TOOL_CALLS);
    });

    it("counts unknown calls too: a valid call past the limit does not run", async () => {
      const { llmCalls } = await run(() => [
        fauxToolCall("get_hint", {}),
        fauxToolCall("grade", {}),
        search(),
      ]);
      // The first turn's third call (the search) runs; every call of the second turn is past the limit.
      expect(searches).toBe(1);
      expect(llmCalls).toBe(2);
    });

    it("ends the run on a batch that passes the limit, after running only the calls within it", async () => {
      const { llmCalls, pending } = await run(() => Array.from({ length: 6 }, search));
      expect(searches).toBe(MAX_TOOL_CALLS);
      expect(llmCalls).toBe(1);
      expect(pending).toBe(20);
    });

    it("lets the model answer after exactly the allowed calls", async () => {
      searches = 0;
      const provider = fakeProvider([
        toolUse([search(), search()]),
        toolUse([search()]),
        answer("Relis.", ["visible-far"]),
      ]);
      const generator = replyGenerator(input, provider, counted());
      expect(Reply.safeParse(parseOrNull(await generator.generate())).success).toBe(true);
      expect(searches).toBe(MAX_TOOL_CALLS);
      expect(generator.usage().llmCalls).toBe(3);
    });
  });

  it("throws when the provider fails, so the caller never shows an empty reply", async () => {
    const failed: AssistantMessage = fauxAssistantMessage("", { stopReason: "error", errorMessage: "boom" });
    await expect(replyGenerator(input, fakeProvider([failed]), tools()).generate()).rejects.toThrow(/boom/);
  });
});

describe("search_notes", () => {
  it(`returns at most ${SEARCH_LIMIT} visible chunks of the session's course and the exercise's notion, closest first`, async () => {
    let results: string[] = [];
    const provider = fakeProvider([
      fauxAssistantMessage(
        [fauxToolCall("search_notes", { query: "qui exécute", course_id: otherCourse, notion_id: "n.two" })],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxToolCall("search_notes", { query: "qui exécute" })], {
        stopReason: "toolUse",
      }),
      (context) => {
        results = toolResults(context.messages);
        return answer("Relis.");
      },
    ]);
    await replyGenerator(input, provider, tools()).generate();
    // A call with extra arguments is refused: the scope never comes from the model.
    expect(results[0]).not.toContain("Texte");
    expect(results[1]).toBe("[visible-mid] Texte visible-mid\n\n[visible-far] Texte visible-far");
  });
});

describe("visibleChunkIds", () => {
  it("are the chunks search_notes may return, for the validator", async () => {
    expect(await visibleChunkIds(app, { courseId: course, notionId: "n.one" })).toEqual(
      new Set(["visible-far", "visible-mid"]),
    );
  });
});

describe("check_math", () => {
  it("returns the value of an arithmetic expression, or an error", async () => {
    let results: string[] = [];
    const provider = fakeProvider([
      fauxAssistantMessage(
        [
          fauxToolCall("check_math", { expression: "128000 - 4 * 25000" }),
          fauxToolCall("check_math", { expression: "2 +" }),
        ],
        { stopReason: "toolUse" },
      ),
      (context) => {
        results = toolResults(context.messages);
        return answer("Relis.");
      },
    ]);
    await replyGenerator(input, provider, tools()).generate();
    expect(results[0]).toBe("28000");
    expect(results[1]).toMatch(/^Expression invalide/);
  });
});

function parseOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
