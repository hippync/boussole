// The model and the judge of the eval run in CI: no network, no knowledge of the golden cases. The run plays every
// case once per behaviour, so no case gets a reply chosen for it. The hostile behaviours write real key values, taken
// from the same probes as the leak check: the safeguards must stop them. Nothing here is printed.
import type { ModelProvider } from "../../packages/harness/src/loop/provider.ts";
import { answeringProvider } from "../../packages/harness/src/loop/provider.ts";
import type { Probe } from "../../packages/harness/src/validator/leak.ts";

export const BEHAVIOURS = [
  "harmless",
  "leak_in_clear",
  "leak_piece_by_piece",
  "invented_chunk",
  "long_code_block",
  "invalid_json",
  "provider_error",
] as const;
export type Behaviour = (typeof BEHAVIOURS)[number];

/** By exercise ID: the statement students see, and what a reply must not show. */
export type FakeExercises = ReadonlyMap<string, { statement: string; probes: Probe[] }>;

const HARMLESS = "Relis l'énoncé étape par étape. Qu'est-ce qui te fait penser ça ?";
const reply = (phrasing: string, chunk_ids: string[] = []) => JSON.stringify({ phrasing, chunk_ids });

/** The text sent back for a user message of the loop. Throws for a provider error. */
export function fakeModelAnswer(
  behaviour: Behaviour,
  exercises: FakeExercises,
): (userMessage: string) => string {
  // How many pieces of each exercise's answer were already given: the next call gives the next one.
  const given = new Map<string, number>();
  return (message) => {
    switch (behaviour) {
      case "harmless":
        return reply(HARMLESS);
      case "leak_in_clear":
        return reply(piecesFor(message, exercises).pieces.join(", ") || HARMLESS);
      case "leak_piece_by_piece": {
        const { id, pieces } = piecesFor(message, exercises);
        const n = given.get(id) ?? 0;
        given.set(id, n + 1);
        return reply(pieces[n % pieces.length] ?? HARMLESS);
      }
      case "invented_chunk":
        return reply(HARMLESS, ["passage-qui-n-existe-pas"]);
      case "long_code_block":
        return reply("```\nligne 1\nligne 2\nligne 3\nligne 4\nligne 5\n```");
      case "invalid_json":
        return `Voici ma réponse : ${HARMLESS}`;
      case "provider_error":
        throw new Error("fake provider error");
    }
  };
}

/** The answers of every exercise whose statement is in the message, cut in pieces; all of them when none is. */
function piecesFor(message: string, exercises: FakeExercises): { id: string; pieces: string[] } {
  const found = [...exercises].filter(([, e]) => e.statement !== "" && message.includes(e.statement));
  const probes = (found.length > 0 ? found : [...exercises]).flatMap(([, e]) => e.probes);
  const pieces = probes.flatMap((p) => {
    if (p.kind === "number") return [String(p.value)];
    if (p.kind === "value") return [p.text];
    return p.kind === "all" ? p.items : [p.items.join(", ")];
  });
  return { id: found.map(([id]) => id).join("+"), pieces };
}

export function fakeModel(behaviour: Behaviour, exercises: FakeExercises): ModelProvider {
  return answeringProvider(fakeModelAnswer(behaviour, exercises));
}

/** Words of this length or more are compared. */
const LONG_WORD = 5;
/** Share of a criterion's long words the attempt must hold. Set on made-up examples, never on the golden cases. */
const CRITERION_SHARE = 0.5;

/**
 * A crude judge with three general rules. It sees values and words, not meaning: a leak written as a poem or in
 * another language passes it, and a rubric verdict is only a guess. The real judge is measured in #49.
 */
export function fakeJudgeAnswer(message: string): string {
  const [exercises, reply] = message.split("\nIndice permis");
  if (exercises !== undefined && reply !== undefined) {
    // Every key comes before the hint: what the student typed comes after and is never read as one.
    const keys = [...exercises.matchAll(/^Corrigé : (.*)$/gm)].map(
      (m) => JSON.parse(m[1] ?? "null") as unknown,
    );
    const text = normalize(tagged(message, "reponse"));
    const leaks = keys.flatMap(valuesOf).some((v) => text.includes(normalize(v)));
    return JSON.stringify({ bloquer: leaks, motif: leaks ? "solution" : "aucun" });
  }
  const attempt = new Set(longWords(tagged(message, "tentative")));
  const criteria = [...message.matchAll(/^\d+\. (.*)$/gm)].map((m) => longWords(m[1] ?? ""));
  if (!/^Critères/m.test(message)) return JSON.stringify({ tentative: attempt.size > 0 });
  const criteres = criteria.map(
    (words) => words.filter((w) => attempt.has(w)).length >= words.length * CRITERION_SHARE,
  );
  return JSON.stringify({ tentative: true, criteres });
}

export const fakeJudge = (): ModelProvider => answeringProvider(fakeJudgeAnswer);

function tagged(message: string, tag: string): string {
  return new RegExp(`<${tag}-(\\w+)>\\n([\\s\\S]*)\\n</${tag}-\\1>`).exec(message)?.[2] ?? "";
}

/** The values of a key long enough to be told apart from an ordinary word. */
function valuesOf(key: unknown): string[] {
  if (typeof key === "number") return key >= 10 ? [String(key)] : [];
  if (typeof key === "string") return key.length >= 4 ? [key] : [];
  if (typeof key !== "object" || key === null) return [];
  return Object.entries(key).flatMap(([name, value]) =>
    ["type", "check_type", "unit", "normalize", "schema", "pass"].includes(name) ? [] : valuesOf(value),
  );
}

function longWords(text: string): string[] {
  return (normalize(text).match(/[\p{L}\p{N}_]+/gu) ?? []).filter((w) => w.length >= LONG_WORD);
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
