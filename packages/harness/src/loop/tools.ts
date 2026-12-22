// The only two tools the model may call (CLAUDE.md §2, ADR 0003). Hints, logging, grading and validation are
// code outside the loop, never tools.
import type { Sql } from "@boussole/db";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import { evaluate } from "./check-math.ts";

/** Passages per search: the eval run measures recall in the top 5. */
export const SEARCH_LIMIT = 5;

/** Turns a query into a vector like the chunks' (ADR 0022). A fake in tests and CI. */
export type EmbedQuery = (text: string) => Promise<number[]>;

export interface ToolDeps {
  /** The student-facing app role: it cannot read the solutions schema at all (ADR 0010). */
  app: Sql;
  /** From the session and the exercise, never from the model or the student's text. */
  scope: { courseId: string; notionId: string };
  embed: EmbedQuery;
}

export function loopTools(deps: ToolDeps): AgentTool[] {
  return [searchNotes(deps), checkMath];
}

/**
 * Visible chunks of the course and notion: `prof` and `hors_cours` only (`perso` chunks have no owner yet), and
 * no exercise statement.
 */
function visible(app: Sql, { courseId, notionId }: ToolDeps["scope"]) {
  return app`course_id = ${courseId} AND notion_id = ${notionId}
             AND source IN ('prof', 'hors_cours') AND type <> 'exercise'`;
}

/** The chunks search_notes can return: the validator's `visibleChunkIds`. */
export async function visibleChunkIds(app: Sql, scope: ToolDeps["scope"]): Promise<Set<string>> {
  const rows = await app<{ id: string }[]>`SELECT id FROM chunks WHERE ${visible(app, scope)}`;
  return new Set(rows.map((r) => r.id));
}

function searchNotes({ app, scope, embed }: ToolDeps): AgentTool {
  return {
    name: "search_notes",
    label: "search_notes",
    description: "Cherche des passages du cours sur la notion de l'exercice.",
    parameters: {
      type: "object",
      properties: { query: { type: "string", description: "Ce que tu cherches, en quelques mots." } },
      required: ["query"],
      additionalProperties: false,
    },
    execute: async (_id, params) => {
      const { query } = params as { query: string };
      const vector = `[${(await embed(query)).join(",")}]`;
      const rows = await app<{ id: string; text: string }[]>`
        SELECT id, text FROM chunks WHERE ${visible(app, scope)}
        ORDER BY embedding <=> ${vector}::vector
        LIMIT ${SEARCH_LIMIT}`;
      const text = rows.map((r) => `[${r.id}] ${r.text}`).join("\n\n") || "Aucun passage trouvé.";
      return { content: [{ type: "text", text }], details: undefined };
    },
  };
}

const checkMath: AgentTool = {
  name: "check_math",
  label: "check_math",
  description: "Calcule une expression arithmétique : nombres, + - * / ^ et parenthèses.",
  parameters: {
    type: "object",
    properties: { expression: { type: "string", description: "Par exemple 128000 - 4 * 25000." } },
    required: ["expression"],
    additionalProperties: false,
  },
  execute: async (_id, params) => {
    const { expression } = params as { expression: string };
    try {
      return { content: [{ type: "text", text: String(evaluate(expression)) }], details: undefined };
    } catch (error) {
      const text = `Expression invalide : ${(error as Error).message}.`;
      return { content: [{ type: "text", text }], details: undefined, isError: true };
    }
  },
};
