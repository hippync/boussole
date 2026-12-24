import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

export interface Sent {
  method: string;
  path: string;
  body: string;
  /** The account the page says it belongs to. */
  user: string | null;
}
type Answer = { status: number; body: unknown } | "down";
/** An answer that arrives when the test says so. */
export function late(): { answer: Promise<Answer>; arrive: (answer: Answer) => void } {
  let arrive!: (answer: Answer) => void;
  const answer = new Promise<Answer>((resolve) => (arrive = resolve));
  return { answer, arrive };
}

export const json = (status: number, body: unknown): Answer => ({ status, body });
export const me = (user_id: string) => json(200, { user_id, course_id: "cours-invente", role: "student" });
export const ME = me("u1");
export const NO_SESSION = json(401, { error: "unauthenticated" });

/** An answer that never arrives. */
export const NEVER = new Promise<never>(() => {});

/** The home page reads it: a test that is not about the course needs no answer of its own. */
const COURSE = json(200, { title: "Cours inventé", notions: [] });

/** No status known: a test that is not about them sees none. */
const STATUSES = json(200, { quizzes: [] });

/** Stands in for the API: `given` maps "METHOD /path" to its next answers; the last one repeats. */
export function fakeApi(given: Record<string, (Answer | Promise<Answer>)[]>): Sent[] {
  const answers: typeof given = { "GET /api/course": [COURSE], "GET /api/quizzes": [STATUSES], ...given };
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    sent.push({
      method,
      path,
      body: String(init.body ?? ""),
      user: new Headers(init.headers).get("x-boussole-user"),
    });
    const queue = answers[`${method} ${path}`];
    const answer = await Promise.race([
      queue && queue.length > 1 ? queue.shift() : queue?.[0],
      new Promise<never>((_, reject) =>
        init.signal?.addEventListener("abort", () => reject(new Error("Aborted"))),
      ),
    ]);
    if (!answer) throw new Error(`Unexpected request: ${method} ${path}`);
    if (answer === "down") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
  return sent;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.title = "";
  history.replaceState(null, "", "/");
});
