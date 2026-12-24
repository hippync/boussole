import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

export interface Sent {
  method: string;
  path: string;
  body: string;
}
type Answer = { status: number; body: unknown } | "down";

export const json = (status: number, body: unknown): Answer => ({ status, body });
export const ME = json(200, { user_id: "u1", course_id: "cours-invente", role: "student" });
export const NO_SESSION = json(401, { error: "unauthenticated" });

/** Stands in for the API: `answers` maps "METHOD /path" to its next answers; the last one repeats. */
export function fakeApi(answers: Record<string, Answer[]>): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    sent.push({ method, path, body: String(init.body ?? "") });
    const queue = answers[`${method} ${path}`];
    const answer = queue && queue.length > 1 ? queue.shift() : queue?.[0];
    if (!answer) throw new Error(`Unexpected request: ${method} ${path}`);
    if (answer === "down") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
  return sent;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});
