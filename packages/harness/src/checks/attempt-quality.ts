/** Why an attempt does not count. `judge`: a borderline attempt the judge found not real (#47). */
export type NotRealReason = "empty" | "too_short" | "dont_know" | "statement_copy" | "judge";

/** Only `real` can climb the hint ladder. `borderline` goes to the judge (#47); if the judge fails, it stays not real. */
export type AttemptQuality =
  { outcome: "real" } | { outcome: "not_real"; reason: NotRealReason } | { outcome: "borderline" };

/** Letters and digits. Fewer than this answers no exercise. */
const MIN_CHARS = 2;
/** Letters and digits. Fewer than this may be a guess (`oui`, `P1`). */
const BORDERLINE_CHARS = 4;
/** A "je sais pas" with more other words than this holds a real idea. */
const DONT_KNOW_MAX_OTHER_WORDS = 10;
/** Share of the attempt's three-word sequences found in the statement. A copy behind a short intro scores 0.9. */
const COPY_NOT_REAL = 0.9;
/** An honest answer that reorders the statement's own sentences scores about 0.76: for the judge, not a refusal. */
const COPY_BORDERLINE = 0.6;
/** Below this many words, a quote from the statement can be the answer (a passage title). */
const COPY_MIN_WORDS = 8;

// Phrases and fillers are matched on normalized words: no case, no accents, spaces for apostrophes and punctuation.
const DONT_KNOW = wordsPattern([
  "(?:je |j )?(?:ne )?(?:sais|comprends|vois) (?:vraiment )?(?:pas|plus|rien)",
  "chais pas",
  "jsp",
  "aucune idee",
  "(?:j ai )?(?:pas|rien) compris",
  "(?:je suis )?perdue?",
  "je bloque",
  "par ou (?:je )?commencer?",
  "aidez? moi",
  "un indice",
  "(?:j ai )?(?:toujours )?rien ecrit",
  "je passe",
  "idk",
  "dk",
  "dunno",
  "(?:i )?(?:don t|dont|do not) (?:know|understand)",
  "no idea",
  "no clue",
  "(?:i m |im )?not sure",
  "(?:i m |im )?(?:lost|stuck)",
  "help me",
  "a hint",
  "skip",
  "pass",
]);
const FILLER = wordsPattern([
  "stp",
  "svp",
  "s il (?:te|vous) plait",
  "merci",
  "desolee?",
  "bon",
  "ben",
  "encore",
  "vraiment",
  "du tout",
  "please",
  "sorry",
  "thanks",
]);

/** Decides in code whether an attempt is a real one (docs/SECURITY.md: fake attempts). */
export function checkAttemptQuality(attempt: string, statement: string): AttemptQuality {
  const words = wordsOf(attempt);
  const chars = words.join("").replaceAll("_", "").length;
  if (chars === 0) return { outcome: "not_real", reason: "empty" };

  const text = words.join(" ");
  const withoutPhrases = text.replace(DONT_KNOW, " ");
  const saysDontKnow = withoutPhrases !== text;
  const otherWords = wordsOf(withoutPhrases.replace(FILLER, " ")).length;
  if (saysDontKnow && otherWords === 0) return { outcome: "not_real", reason: "dont_know" };

  if (chars < MIN_CHARS) return { outcome: "not_real", reason: "too_short" };

  const copied = copiedShare(words, wordsOf(statement));
  if (copied >= COPY_NOT_REAL && words.length >= COPY_MIN_WORDS) {
    return { outcome: "not_real", reason: "statement_copy" };
  }

  if (
    copied >= COPY_BORDERLINE ||
    (saysDontKnow && otherWords <= DONT_KNOW_MAX_OTHER_WORDS) ||
    chars < BORDERLINE_CHARS ||
    (words.length === 1 && !/\d/.test(text) && !isOrdering(text, statement))
  ) {
    return { outcome: "borderline" };
  }
  return { outcome: "real" };
}

/** `dbace`: every letter is the label of an item in the statement (`A)`, `B)`...), and none is used twice. */
function isOrdering(word: string, statement: string): boolean {
  const labels = new Set(
    Array.from(normalize(statement).matchAll(/(?<![\p{L}\d_])\p{L}(?=\))/gu), ([l]) => l),
  );
  const letters = [...word];
  return new Set(letters).size === letters.length && letters.every((letter) => labels.has(letter));
}

/** Share of the attempt's three-word sequences that the statement also contains. */
function copiedShare(attempt: string[], statement: string[]): number {
  const sequences = threeWordSequences(attempt);
  const known = new Set(threeWordSequences(statement));
  return sequences.length === 0 ? 0 : sequences.filter((s) => known.has(s)).length / sequences.length;
}

function threeWordSequences(words: string[]): string[] {
  return words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`);
}

function wordsOf(text: string): string[] {
  return normalize(text).match(/[\p{L}\d_]+/gu) ?? [];
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function wordsPattern(phrases: string[]): RegExp {
  return new RegExp(`(?<![\\p{L}\\d_])(?:${phrases.join("|")})(?![\\p{L}\\d_])`, "gu");
}
