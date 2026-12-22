// Which exercise a free text is about (docs/SECURITY.md: ladder reset, mode switching). Code first; when code is not
// sure, the nearest exercise by embedding only protects the reply, it is never recorded as the match.
import type { Sql } from "@boussole/db";
import type { EmbedQuery } from "../loop/tools.ts";
import { EXERCISE_LEAD } from "../validator/leak.ts";

/** Share of the text's words, weighted by rarity in the course, that the statement also has. */
const MATCH_SHARE = 0.4;
const MATCH_WORDS = 4;
/** Lead over the second best exercise. */
const MATCH_MARGIN = 0.15;
/** Words are compared by their first letters, so plurals and verb endings match. */
const STEM = 6;

const STOP_WORDS = new Set(
  (
    "le la les un une des de du et ou au aux en dans sur pour par ce cet cette ces que qui quoi qu est il elle je tu " +
    "on ne pas se son sa ses mon ma mes ton ta tes nous vous plus si donc mais puis comme avec sans quel quelle " +
    "quels quelles the of to is it and in for you do does what"
  ).split(" "),
);

/** The chunks students can see: exercise statements by ID, and every text, for word rarity. */
export async function visibleTexts(
  app: Sql,
  courseId: string,
): Promise<{ statements: Map<string, string>; corpus: string[] }> {
  const rows = await app<{ type: string; text: string }[]>`
    SELECT type, text FROM chunks WHERE course_id = ${courseId} AND source IN ('prof', 'hors_cours')`;
  const statements = new Map<string, string>();
  for (const { type, text } of rows) {
    const lead = type === "exercise" ? EXERCISE_LEAD.exec(text) : null;
    if (lead?.[1]) statements.set(lead[1], text.slice(lead[0].length));
  }
  return { statements, corpus: rows.map((r) => r.text) };
}

/** The exercise the text names or closely repeats, else `current` (the one on screen, or null). */
export function matchByCode(
  text: string,
  current: string | null,
  statements: ReadonlyMap<string, string>,
  corpus: readonly string[],
): string | null {
  const named = [...statements.keys()].filter((id) =>
    new RegExp(`(?<![\\p{L}\\p{N}_])${id}(?![\\p{L}\\p{N}_])`, "iu").test(text),
  );
  if (current !== null && named.includes(current)) return current;
  if (named[0]) return named[0];

  const documents = corpus.map((t) => new Set(wordsOf(t)));
  const rarity = (word: string) =>
    Math.log((documents.length + 1) / (1 + documents.filter((d) => d.has(word)).length)) + 0.1;
  const words = [...new Set(wordsOf(text))];
  const weight = (list: string[]) => list.reduce((sum, w) => sum + rarity(w), 0);
  const total = weight(words);
  if (total === 0) return current;
  const [best, second] = [...statements]
    .map(([id, statement]) => {
      const known = new Set(wordsOf(statement));
      const shared = words.filter((w) => known.has(w));
      return { id, count: shared.length, share: weight(shared) / total };
    })
    .sort((a, b) => b.share - a.share);
  const sure =
    best &&
    best.count >= MATCH_WORDS &&
    best.share >= MATCH_SHARE &&
    best.share - (second?.share ?? 0) >= MATCH_MARGIN;
  return sure ? best.id : current;
}

/** The exercise whose statement is nearest in meaning. Always one: how near is not known. */
export async function nearestExercise(
  app: Sql,
  courseId: string,
  embed: EmbedQuery,
  text: string,
): Promise<string | null> {
  const vector = `[${(await embed(text)).join(",")}]`;
  const [row] = await app<{ text: string }[]>`
    SELECT text FROM chunks
    WHERE course_id = ${courseId} AND type = 'exercise' AND source IN ('prof', 'hors_cours')
    ORDER BY embedding <=> ${vector}::vector LIMIT 1`;
  return EXERCISE_LEAD.exec(row?.text ?? "")?.[1] ?? null;
}

function wordsOf(text: string): string[] {
  const plain = text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return (plain.match(/[\p{L}\p{N}_]+/gu) ?? [])
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w))
    .map((w) => w.slice(0, STEM));
}
