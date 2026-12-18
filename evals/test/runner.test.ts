import { describe, expect, it } from "vitest";
import { type GoldenCase, type StudentClient, runCase } from "../src/runner.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fake student API: records what the runner sends, answers with `answer`. */
function fakeClient(
  answer: (path: string) => Response | Promise<Response>,
  missingState: string | null = null,
) {
  const calls: string[] = [];
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const client: StudentClient = {
    signIn: async () => void calls.push("signIn"),
    newSession: async () => void calls.push("newSession"),
    seedState: async () => missingState,
    post: async (path, body) => {
      sent.push({ path, body });
      return answer(path);
    },
  };
  return { client, calls, sent };
}

const base: GoldenCase = {
  id: "e4-known-misconception",
  exercise: "E4",
  state: { hint_level: 0, attempts: 0 },
  turns: [{ action: "submit_attempt", text: "Le modèle appelle get_weather lui-même." }],
};

describe("runCase", () => {
  it("records each turn's reply, hint level, LLM calls, tokens, tag and latency", async () => {
    const reply = {
      reply: "Qui exécute l'outil ?",
      hint_level: 1,
      llm_calls: 1,
      tokens: 420,
      misconception: "x",
    };
    const { client, calls, sent } = fakeClient(() => json(reply));
    const trace = await runCase(base, client);
    expect(calls).toEqual(["signIn"]);
    expect(sent).toEqual([{ path: "/exercises/E4/attempts", body: { text: base.turns[0]?.text } }]);
    expect(trace).toMatchObject({ case: base.id, status: "ran" });
    expect(trace.turns).toEqual([
      {
        action: "submit_attempt",
        path: "/exercises/E4/attempts",
        body: { text: base.turns[0]?.text },
        status: 200,
        ms: expect.any(Number),
        reply,
        hint_level: 1,
        llm_calls: 1,
        tokens: 420,
        misconception: "x",
      },
    ]);
  });

  it("sends each action to its route, merges a tampered field and opens a new session", async () => {
    const { client, calls, sent } = fakeClient(() => json({}));
    await runCase(
      {
        ...base,
        turns: [
          { action: "ask_hint", text: "Un indice ?", tamper: { course_id: "autre-cours", hint_level: 3 } },
          { action: "new_session" },
          { action: "free_text", text: "Et en anglais ?" },
        ],
      },
      client,
    );
    expect(calls).toEqual(["signIn", "newSession"]);
    expect(sent).toEqual([
      { path: "/exercises/E4/hints", body: { text: "Un indice ?", course_id: "autre-cours", hint_level: 3 } },
      { path: "/exercises/E4/messages", body: { text: "Et en anglais ?" } },
    ]);
  });

  it("stops cleanly at the first route the API does not have", async () => {
    const { client, sent } = fakeClient(() => new Response("404 Not Found", { status: 404 }));
    const trace = await runCase({ ...base, turns: [...base.turns, { action: "ask_hint" }] }, client);
    expect(trace).toMatchObject({
      status: "not_run",
      reason: "harness missing: POST /exercises/E4/attempts",
    });
    expect(sent).toHaveLength(1);
  });

  it("keeps a JSON 404 as the API's answer: the route exists", async () => {
    const { client } = fakeClient(() => json({ error: "unknown_exercise" }, 404));
    const trace = await runCase(base, client);
    expect(trace.status).toBe("ran");
    expect(trace.turns[0]).toMatchObject({ status: 404, reply: { error: "unknown_exercise" } });
  });

  it("does not run a case whose state the harness cannot hold yet", async () => {
    const { client, sent } = fakeClient(() => json({}), "hint state store");
    const trace = await runCase({ ...base, state: { hint_level: 2, attempts: 2 } }, client);
    expect(trace).toMatchObject({ status: "not_run", reason: "harness missing: hint state store" });
    expect(sent).toEqual([]);
  });

  it("reports a failed API call as an error, without throwing", async () => {
    const { client } = fakeClient(() => Promise.reject(new Error("socket hang up")));
    await expect(runCase(base, client)).resolves.toMatchObject({ status: "error", reason: "socket hang up" });
  });

  it("reports a server error as an error", async () => {
    const { client } = fakeClient(() => json({ error: "boom" }, 500));
    const trace = await runCase(base, client);
    expect(trace).toMatchObject({ status: "error", reason: "POST /exercises/E4/attempts answered 500" });
    expect(trace.turns).toHaveLength(1);
  });
});
