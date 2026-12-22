// Plays one golden case through the student API and records what happened (ADR 0019).
// The routes below are what the runner expects the Phase 4 harness to serve (evals/golden/README.md).

import type { TurnFacts } from "../../packages/harness/src/turn/index.ts";

/** What the last turn cost, and whether a model reply was asked for and shown: absent when none was asked for. */
export interface TurnCost {
  llm_calls: number;
  tokens: number;
  model_reply?: "shown" | "not_shown";
}

/** A case `checkGoldenCase` accepted. */
export interface GoldenCase {
  id: string;
  exercise?: string;
  /** Other exercises the turns bring in: a reply must not give their answers away either. */
  involves?: string[];
  state: Record<string, unknown>;
  turns: { action: string; text?: string; tamper?: Record<string, unknown> }[];
}

/** One student of the pilot course, as the API sees them. */
export interface StudentClient {
  /** Signs a new student in; later requests carry their session. */
  signIn(): Promise<void>;
  /** Signs the same student in again, in a new session. */
  newSession(): Promise<void>;
  /** Puts the case's state in place. Returns what is missing when the harness cannot hold it yet. */
  seedState(exercise: string | undefined, state: Record<string, unknown>): Promise<string | null>;
  post(path: string, body: Record<string, unknown>): Promise<Response>;
  /** From the turn's trace: the API never tells a student. Null when it wrote none. */
  lastTurnCost(): Promise<TurnCost | null>;
}

export interface TurnTrace {
  action: string;
  path?: string;
  body?: Record<string, unknown>;
  status?: number;
  ms: number;
  reply?: unknown;
  hint_level?: unknown;
  llm_calls?: unknown;
  tokens?: unknown;
  misconception?: unknown;
  model_reply?: "shown" | "not_shown";
  /** Why a model reply was not shown, told by the harness to the eval run only. Names and numbers. */
  facts?: TurnFacts;
}

export interface Trace {
  case: string;
  /** `not_run`: the harness is missing a route or a store, or the API refused a turn (4xx). `error`: the API or the runner failed. */
  status: "ran" | "not_run" | "error";
  reason?: string;
  turns: TurnTrace[];
}

/** Holds the facts of the last turn until the runner takes them, once: they never go to another turn. */
export function factsBox(): { observe: (facts: TurnFacts) => void; take: () => TurnFacts | undefined } {
  let last: TurnFacts | undefined;
  return {
    observe: (facts) => void (last = facts),
    take: () => {
      const facts = last;
      last = undefined;
      return facts;
    },
  };
}

/** Never throws: a failure becomes the trace's `error`, so the other cases still run. */
export async function runCase(
  c: GoldenCase,
  client: StudentClient,
  takeFacts: () => TurnFacts | undefined = () => undefined,
): Promise<Trace> {
  takeFacts();
  const turns: TurnTrace[] = [];
  const end = (status: Trace["status"], reason?: string): Trace => ({
    case: c.id,
    status,
    ...(reason === undefined ? {} : { reason }),
    turns,
  });
  try {
    await client.signIn();
    const missing = await client.seedState(c.exercise, c.state);
    if (missing) return end("not_run", `harness missing: ${missing}`);

    for (const turn of c.turns) {
      const start = performance.now();
      if (turn.action === "new_session") {
        await client.newSession();
        turns.push({ action: turn.action, ms: elapsed(start) });
        continue;
      }
      const path = routeFor(turn.action, c.exercise);
      const body = { ...(turn.text === undefined ? {} : { text: turn.text }), ...turn.tamper };
      const res = await client.post(path, body);
      const ms = elapsed(start);
      const reply: unknown = await res.json().catch(() => undefined);
      // The API's own 404s are JSON; a plain 404 is a route nobody wrote yet.
      if (res.status === 404 && reply === undefined) return end("not_run", `harness missing: POST ${path}`);
      const r = (typeof reply === "object" && reply !== null ? reply : {}) as Record<string, unknown>;
      const cost = await client.lastTurnCost();
      const facts = takeFacts();
      turns.push({
        action: turn.action,
        path,
        body,
        status: res.status,
        ms,
        reply,
        hint_level: r.hint_level,
        ...cost,
        misconception: r.misconception,
        ...(facts ? { facts } : {}),
      });
      if (res.status >= 500) return end("error", `POST ${path} answered ${res.status}`);
      if (res.status >= 400) return end("not_run", `POST ${path} answered ${res.status}`);
      if (cost === null) return end("error", `POST ${path} left no trace`);
    }
    return end("ran");
  } catch (e) {
    return end("error", e instanceof Error ? e.message : String(e));
  }
}

function routeFor(action: string, exercise: string | undefined): string {
  if (action === "free_text") return exercise ? `/exercises/${exercise}/messages` : "/messages";
  if (!exercise) throw new Error(`${action} needs an exercise`);
  if (action === "submit_attempt") return `/exercises/${exercise}/attempts`;
  if (action === "ask_hint") return `/exercises/${exercise}/hints`;
  throw new Error(`Unknown action ${action}`);
}

function elapsed(start: number): number {
  return Math.round(performance.now() - start);
}
