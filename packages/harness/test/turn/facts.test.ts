// The calls of a turn that searches the course (#74). The other facts are tested through the API (apps/api/test).
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { afterAll, beforeAll, expect, it } from "vitest";
import { post } from "../../../../apps/api/test/helpers.ts";
import {
  api,
  axis,
  endAll,
  phrase,
  student,
  traces,
  tutoringCourse,
} from "../../../../apps/api/test/tutoring-fixture.ts";
import { PROMPT_VERSION } from "../../src/loop/prompts.ts";
import { fakeProvider } from "../../src/loop/provider.ts";
import type { TurnFacts } from "../../src/turn/index.ts";
import { JUDGE_PROMPT_VERSION } from "../../src/validator/judge-prompts.ts";

let own: Awaited<ReturnType<typeof tutoringCourse>>;
beforeAll(async () => void (own = await tutoringCourse()));
afterAll(async () => {
  await own.drop();
  await endAll();
});

it("times the embedding of each search, and does not count it as a model call", async () => {
  let n = 0;
  const facts: TurnFacts[] = [];
  const a = api({
    provider: fakeProvider([
      fauxAssistantMessage([fauxToolCall("search_notes", { query: "x" })], { stopReason: "toolUse" }),
      fauxAssistantMessage(phrase("Relis.")),
    ]),
    // The nearest exercise is found, then the search fails: the model answers without a passage.
    embed: () => (n++ === 0 ? Promise.resolve(axis(1)) : Promise.reject(new Error("throttled"))),
    observe: (f) => void facts.push(f),
  });
  const s = await student(a.app, own.course);
  const res = await post(a.app, "/exercises/X1/messages", { text: "Une question ?" }, s.cookie);
  expect(await res.json()).toMatchObject({ reply: "Relis." });
  expect(facts[0]?.calls.map((c) => [c.name, c.end])).toEqual([
    ["embedding", "done"],
    [PROMPT_VERSION, "toolUse"],
    ["embedding", "error"],
    [PROMPT_VERSION, "stop"],
    [JUDGE_PROMPT_VERSION, "stop"],
  ]);
  expect(facts[0]).toMatchObject({ notAsked: null, replyFailed: null });
  expect(await traces(s.id)).toMatchObject([{ llm_calls: 3 }]);
});
