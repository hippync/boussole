// The tutoring routes (#48). Each one is a single turn of the harness; the body gives the student's text and nothing
// else: the course and the user come from the session, the hint level from the gate.
import type { MaxTextLength, TutorError, TutorReply } from "@boussole/api-types";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { TurnRequest, Tutor } from "../../../../packages/harness/src/turn/index.ts";
import type { AppEnv } from "../auth/session.ts";

/** Characters. The longest pilot answer is a few hundred. */
export const MAX_TEXT_LENGTH: MaxTextLength = 4000;
const MAX_BODY_BYTES = 64 * 1024;

export function tutoringRoutes(tutor: Tutor) {
  const turn = async (
    c: Context<AppEnv>,
    action: TurnRequest["action"],
    exerciseId: string | null,
  ): Promise<Response> => {
    const text = await readText(c, action);
    if (text === null) return c.json<{ error: TutorError }>({ error: "bad_request" }, 400);
    if (text.length > MAX_TEXT_LENGTH) return c.json<{ error: TutorError }>({ error: "text_too_long" }, 413);
    const { userId, courseId } = c.get("session");
    const result = await tutor.turn({ userId, courseId, action, exerciseId, text });
    if (result.ok) return c.json<TutorReply>(result.reply);
    return c.json<{ error: TutorError }>(
      { error: result.error },
      result.error === "unknown_exercise" ? 404 : 409,
    );
  };
  const limit = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json<{ error: TutorError }>({ error: "text_too_long" }, 413),
  });
  return new Hono<AppEnv>()
    .post("/exercises/:id/attempts", limit, (c) => turn(c, "submit_attempt", c.req.param("id")))
    .post("/exercises/:id/hints", limit, (c) => turn(c, "ask_hint", c.req.param("id")))
    .post("/exercises/:id/messages", limit, (c) => turn(c, "free_text", c.req.param("id")))
    .post("/messages", limit, (c) => turn(c, "free_text", null));
}

/** Only `text` is read. Null when the body is not usable: a hint request may have no text, an attempt may be empty. */
async function readText(c: Context<AppEnv>, action: TurnRequest["action"]): Promise<string | null> {
  const body: unknown = await c.req.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { text } = body as Record<string, unknown>;
  if (text === undefined && action === "ask_hint") return "";
  if (typeof text !== "string") return null;
  return action === "free_text" && text.trim() === "" ? null : text;
}
