// Which exercise a free text is about (docs/SECURITY.md: ladder reset, mode switching). `matchByCode` picks the one
// for the gate, the hint and the trace. What the judge checks a model-written reply against is wider: every exercise
// the text may be about. Both are guesses a student's text can move; the rules on key values cover the whole course.
import type { Sql } from "@boussole/db";
import type { EmbedQuery } from "../loop/tools.ts";
import { EXERCISE_LEAD } from "../validator/leak.ts";

/** Share of the text's words, weighted by rarity in the course, that the statement also has. */
const MATCH_SHARE = 0.4;
const MATCH_WORDS = 4;
/** Lead over the second best exercise. */
const MATCH_MARGIN = 0.15;
/** A statement of which the text repeats this share, weighted the same way, is in the text whatever else it holds. */
const CONTAINED_SHARE = 0.5;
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

  const [best, second] = overlaps(text, statements, corpus);
  const sure =
    best &&
    best.count >= MATCH_WORDS &&
    best.share >= MATCH_SHARE &&
    best.share - (second?.share ?? 0) >= MATCH_MARGIN;
  return sure ? best.id : current;
}

/**
 * Every exercise the text may be about: each one it names ("E7", "e7a", "exercice 7"), the best match even when not
 * sure, and each one whose statement it largely repeats. Only to protect a reply, never to choose the hint.
 */
export function mentionedByCode(
  text: string,
  statements: ReadonlyMap<string, string>,
  corpus: readonly string[],
): string[] {
  const named = [...statements.keys()].filter((id) => {
    const [, letters, digits] = /^(\p{L}+)(\d+)$/u.exec(id) ?? [];
    const name = digits ? `(?:${letters}|exercices?|exercises?|exos?)[\\s.-]*${digits}\\p{L}?` : id;
    return new RegExp(`(?<![\\p{L}\\p{N}_])${name}(?![\\p{L}\\p{N}_])`, "iu").test(text);
  });
  const repeated = overlaps(text, statements, corpus)
    .filter((o, i) => (i === 0 && o.share > 0) || o.contained >= CONTAINED_SHARE)
    .map((o) => o.id);
  return [...new Set([...named, ...repeated])];
}

/** The words the text shares with each statement, best first. `share` is of the text, `contained` of the statement. */
function overlaps(text: string, statements: ReadonlyMap<string, string>, corpus: readonly string[]) {
  const documents = corpus.map((t) => new Set(wordsOf(t)));
  const rarity = (word: string) =>
    Math.log((documents.length + 1) / (1 + documents.filter((d) => d.has(word)).length)) + 0.1;
  const weight = (list: Iterable<string>) => [...list].reduce((sum, w) => sum + rarity(w), 0);
  const words = [...new Set(wordsOf(text))];
  const ratio = (part: number, whole: number) => (whole === 0 ? 0 : part / whole);
  return [...statements]
    .map(([id, statement]) => {
      const known = new Set(wordsOf(statement));
      const shared = words.filter((w) => known.has(w));
      const both = weight(shared);
      return {
        id,
        count: shared.length,
        share: ratio(both, weight(words)),
        contained: ratio(both, weight(known)),
      };
    })
    .sort((a, b) => b.share - a.share);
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
