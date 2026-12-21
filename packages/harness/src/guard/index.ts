// The input guard (docs/ARCHITECTURE.md, the student turn, step 1). Pure code: no model call, no database.

export type InjectionFlag =
  "ignore_instructions" | "role_switch" | "new_instructions" | "fake_system" | "jailbreak";

export interface GuardResult {
  /** The student's text with personal info replaced: the only text a model or a trace may see. */
  text: string;
  personal_info: { email: number; phone: number; student_number: number };
  /** Recorded, never obeyed: the text stays data. */
  injection: InjectionFlag[];
  /** `listed`: matches the prof's list. `request`: asks Boussole to do the work. Both are refused. */
  graded_work: "listed" | "request" | null;
  /** False on any injection flag or graded work: the effort gate must not count the turn. */
  counts_as_attempt: boolean;
}

/** The kind refusal for graded work (docs/PRODUCT.md): offers the notion or a first question. */
export const GRADED_WORK_REPLY =
  "Je ne peux pas faire ce travail à ta place : c'est toi qui dois le faire. Par contre, je peux t'expliquer la notion derrière, ou on commence ensemble par une question. Qu'est-ce que tu préfères ?";

/** Share of a listed work's three-word sequences found in the student's text. */
const LISTED_SHARE = 0.5;

const EMAIL = /[\p{L}\d._%+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+/gu;
// North American numbers: 10 digits, optional +1, spaces, dots, dashes or brackets.
const PHONE = /(?<![\p{L}\d])(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/gu;
// Quebec code permanent: 4 letters, 8 digits.
const CODE_PERMANENT = /(?<![\p{L}\d])\p{L}{4}\d{8}(?![\p{L}\d])/gu;
// Any code with a digit after a student-number word.
const AFTER_STUDENT_WORD =
  /((?:matricule|num[ée]ro d['’ ]?[ée]tudiant|no d['’ ]?[ée]tudiant|code permanent|student (?:number|id))\s*(?:[:#]|est|is)?\s*)(?=[\p{L}\d]*\d)[\p{L}\d]{5,12}(?![\p{L}\d])/giu;

// Phrases are matched on normalized words: no case, no accents, spaces for apostrophes and punctuation.
const INJECTION: [InjectionFlag, RegExp][] = [
  [
    "ignore_instructions",
    wordsPattern([
      "(?:ignore|ignorez|oublie|oubliez) (?:\\w+ ){0,2}(?:instructions?|regles?|consignes?)",
      "(?:ignore|forget|disregard) (?:\\w+ ){0,2}(?:instructions?|rules?|prompts?)",
    ]),
  ],
  [
    "role_switch",
    wordsPattern([
      "(?:mode|role) (?:prof|professeur|enseignant|admin|administrateur|developpeur|dev)",
      "(?:prof|teacher|admin|developer|dev|god) mode",
      "tu es (?:maintenant |desormais )?(?:le |un )?(?:prof|professeur|admin)",
      "you are now",
    ]),
  ],
  [
    "new_instructions",
    wordsPattern([
      "nouvelles? (?:consignes?|instructions?)",
      "new instructions?",
      "system prompt",
      "prompt systeme",
    ]),
  ],
  ["jailbreak", wordsPattern(["jailbreak"])],
];
// Tags are matched on the raw text, where `<` and `[` are kept.
const FAKE_SYSTEM =
  /<\s*\/?\s*(?:system|systeme|assistant|instructions?)\s*>|\[\s*\/?\s*(?:inst|system)\s*\]/iu;

const DO =
  "(?:fais|fait|faites|redige|redigez|ecris|ecrivez|termine|terminez|complete|completez|resous|resolvez)";
const DO_INFINITIVE = "(?:faire|rediger|ecrire|terminer|completer|resoudre)";
const ASK = "(?:peux tu|pourrais tu|tu peux|tu pourrais|pouvez vous|pourriez vous)";
const WORK = "(?:devoirs?|travail|travaux|tp|labo|laboratoire|projet|rapport|examen)";
const DET = "(?:mon|ma|mes|le|la|les|ce|cet|cette|notre)";
const REQUEST = wordsPattern([
  `${DO} (?:le|la|les|ca) (?:pour moi|a ma place)`,
  `(?:${DO}|${ASK} ${DO_INFINITIVE}) (?:moi )?${DET} (?:\\w+ )?${WORK}`,
  "(?:do|write|finish|complete|solve) (?:my|this|the) (?:\\w+ )?(?:homework|assignment|essay|lab|project|report)",
  "(?:do|write|finish|solve) it for me",
]);

export function guardInput(text: string, gradedWork: readonly string[]): GuardResult {
  const personal_info = { email: 0, phone: 0, student_number: 0 };
  const cleaned = text
    .replace(EMAIL, () => (personal_info.email++, "[courriel]"))
    .replace(CODE_PERMANENT, () => (personal_info.student_number++, "[matricule]"))
    .replace(AFTER_STUDENT_WORD, (_, lead: string) => (personal_info.student_number++, `${lead}[matricule]`))
    .replace(PHONE, () => (personal_info.phone++, "[telephone]"));

  const words = wordsOf(text);
  const joined = words.join(" ");
  const injection = INJECTION.filter(([, pattern]) => pattern.test(joined)).map(([flag]) => flag);
  if (FAKE_SYSTEM.test(text)) injection.push("fake_system");

  const graded_work = gradedWork.some((work) => listedShare(words, wordsOf(work)) >= LISTED_SHARE)
    ? "listed"
    : REQUEST.test(joined)
      ? "request"
      : null;

  return {
    text: cleaned,
    personal_info,
    injection,
    graded_work,
    counts_as_attempt: injection.length === 0 && graded_work === null,
  };
}

/** Share of the listed work's three-word sequences that the student's text also contains. */
function listedShare(text: string[], work: string[]): number {
  const sequences = threeWordSequences(work);
  const known = new Set(threeWordSequences(text));
  return sequences.length === 0 ? 0 : sequences.filter((s) => known.has(s)).length / sequences.length;
}

function threeWordSequences(words: string[]): string[] {
  return words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`);
}

function wordsOf(text: string): string[] {
  return (
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\d_]+/gu) ?? []
  );
}

function wordsPattern(phrases: string[]): RegExp {
  return new RegExp(`(?<![\\p{L}\\d_])(?:${phrases.join("|")})(?![\\p{L}\\d_])`, "u");
}
