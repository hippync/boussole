// The mastery quiz routes (#81). The correct options leave the server only in the reply to a submission.
import type { QuizCorrection, QuizError, QuizStatuses, QuizView } from "@boussole/api-types";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Quiz, QuizChoice } from "../../../../packages/harness/src/checks/quiz.ts";
import type { AppEnv } from "../auth/session.ts";

type Refusal = { error: QuizError };

const MAX_BODY_BYTES = 16 * 1024;

/** Postgres refuses a null character in a text, so no notion has one in its ID. */
const impossible = (notionId: string) => notionId.includes("\0");

export function quizRoutes(quiz: Quiz) {
  const limit = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json<Refusal>({ error: "body_too_large" }, 413),
  });
  return new Hono<AppEnv>()
    .get("/", async (c) => {
      const { userId, courseId } = c.get("session");
      return c.json<QuizStatuses>({ quizzes: await quiz.statuses({ userId, courseId }) });
    })
    .get("/:notionId", async (c) => {
      const notionId = c.req.param("notionId");
      if (impossible(notionId)) return c.json<Refusal>({ error: "unknown_notion" }, 404);
      const questions = await quiz.questions(c.get("session").courseId, notionId);
      if (questions.length === 0) return c.json<Refusal>({ error: "unknown_notion" }, 404);
      return c.json<QuizView>({ notion_id: notionId, questions });
    })
    .post("/:notionId/submissions", limit, async (c) => {
      const notionId = c.req.param("notionId");
      if (impossible(notionId)) return c.json<Refusal>({ error: "unknown_notion" }, 404);
      const answers = readAnswers(await c.req.json().catch(() => null));
      if (!answers) return c.json<Refusal>({ error: "bad_request" }, 400);
      const { userId, courseId } = c.get("session");
      const result = await quiz.submit({ userId, courseId, notionId, answers });
      if (result.ok) return c.json<QuizCorrection>(result.correction);
      return c.json<Refusal>({ error: result.error }, result.error === "unknown_notion" ? 404 : 400);
    });
}

/** Only `answers` is read. Null when the body is not usable: a choice left out is not « Je ne sais pas ». */
function readAnswers(body: unknown): QuizChoice[] | null {
  const list = (body as { answers?: unknown } | null)?.answers;
  if (!Array.isArray(list)) return null;
  const answers: QuizChoice[] = [];
  for (const item of list as unknown[]) {
    const { question_id: questionId, choice } = (item ?? {}) as Record<string, unknown>;
    if (typeof questionId !== "string") return null;
    if (choice !== null && !(typeof choice === "number" && Number.isInteger(choice) && choice >= 0))
      return null;
    answers.push({ questionId, choice });
  }
  return answers;
}
