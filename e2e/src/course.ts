// The course of the browser test: invented, about bees, far from the pilot. Written to a temporary folder and loaded
// by the real loader. Every text a student must not see yet holds a mark of its own, so finding one is a leak.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const COURSE = {
  id: "e2e-rucher",
  title: "Le rucher de démonstration : observer et récolter",
};
export const VISIT = { id: "rucher.visite", title: "Visiter une ruche" };
export const HONEY = { id: "rucher.miel", title: "Récolter le miel" };
/** `R1` is worked through to the end; `R2` and `R3` are never tried. */
const EXERCISES = [
  { id: "R1", notion: VISIT.id },
  { id: "R2", notion: VISIT.id },
  { id: "R3", notion: HONEY.id },
];
export const MAX_CHECKS = 6;

const LEVELS = [1, 2, 3] as const;

/** A text the student must not see at first. Each of its sentences holds the mark, so that none can leak alone. */
interface Hidden {
  name: string;
  mark: string;
  text: string;
}
const key = (name: string, word: string): Hidden => ({ name: `key ${name}`, mark: word, text: word });
const hint = (exercise: string, level: number): Hidden => {
  const mark = `zqindice-${exercise.toLowerCase()}-${level}`;
  const text =
    level === 3
      ? `Un autre cas, celui d'un verger ${mark}.\n\n\`\`\`\nsécateur, échelle, panier, gants, ficelle, étiquettes, caisse, ${mark}\n\`\`\`\n\nReprends la même démarche ${mark}.`
      : `Regarde ce qui protège ${mark}. Puis regarde ce qui calme ${mark}.`;
  return { name: `hint ${exercise} ${level}`, mark, text };
};
const feedback = (n: number, first: string, second: string): Hidden => {
  const mark = `zqretour-${n}`;
  return { name: `feedback ${n}`, mark, text: `${first} ${mark}. ${second} ${mark}.` };
};
const why = (question: string): Hidden => {
  const mark = `zqexplication-${question.toLowerCase()}`;
  return { name: `why ${question}`, mark, text: `C'est écrit dans la notion ${mark}. Relis-la ${mark}.` };
};

/** The answer to R1, typed by the test at the end. */
export const TOOLS = ["zqenfumoir", "zqbrosse", "zqvoile"];
const KEYS = {
  R1: { check_type: "set", expected: TOOLS },
  R2: { check_type: "exact", expected: "zqpropolis" },
  R3: { check_type: "exact", expected: "zqoperculée" },
};

/** Feedback 1 is written for this one. */
export const KNOWN_WRONG = "Je pense que la fumée endort toutes les abeilles de la ruche.";
/** No feedback is written for this one: the fake model answers. */
export const UNKNOWN_WRONG = "gants cirés, seau bleu, corde longue";

const question = (id: string, notion: string, text: string, options: string[], correct: number) => ({
  id,
  notion,
  text,
  options,
  correct,
});
export const QUIZ = [
  question(
    "V1",
    VISIT.id,
    "Quand vaut-il mieux ouvrir la ruche ?",
    ["Le soir", "Par temps doux", "Sous la pluie"],
    1,
  ),
  question(
    "V2",
    VISIT.id,
    "Que font les abeilles quand elles sentent la fumée ?",
    ["Elles mangent", "Elles dorment"],
    0,
  ),
  question("V3", VISIT.id, "Par où commence la visite ?", ["Par le centre", "Par le toit", "Par un bord"], 2),
  question("M1", HONEY.id, "Que laisse-t-on aux abeilles ?", ["Des réserves", "Rien"], 0),
  question("M2", HONEY.id, "Où range-t-on les cadres récoltés ?", ["Au soleil", "Dans une caisse fermée"], 1),
  question("M3", HONEY.id, "Quand récolte-t-on ?", ["En été", "En hiver"], 0),
];

export const HIDDEN: Hidden[] = [
  ...TOOLS.map((tool, i) => key(`R1 ${i + 1}`, tool)),
  key("R2", KEYS.R2.expected),
  key("R3", KEYS.R3.expected),
  ...EXERCISES.flatMap(({ id }) => LEVELS.map((level) => hint(id, level))),
  feedback(1, "La fumée n'endort pas les abeilles", "Elle les occupe"),
  feedback(2, "On ne prend pas tout le miel", "Il en reste pour l'hiver"),
  ...QUIZ.map(({ id }) => why(id)),
];

/** The title the server gives to "answer vs expected", for hint level 2 only (docs/SECURITY.md). */
export const COMPARISON = "TA RÉPONSE VS L'ATTENDU";

/** What must not reach the browser, by name. The path unlocks each one when the rules of the course allow it. */
export const SECRETS = new Map<string, string>([
  ...HIDDEN.map(({ name, mark }): [string, string] => [name, mark]),
  ["the comparison", COMPARISON],
]);

const hidden = (name: string): Hidden => {
  const found = HIDDEN.find((h) => h.name === name);
  if (!found) throw new Error(`No hidden text "${name}"`);
  return found;
};
export const textOf = (name: string) => hidden(name).text;
export const markOf = (name: string) => hidden(name).mark;

const passage = (notion: string, type: string, text: string) => ({
  id: `${notion}/${type}-1`,
  notion,
  type,
  source: "prof",
  section: "1",
  text,
});

const FILES = {
  "notion-map.json": {
    course: COURSE,
    notions: [
      {
        ...VISIT,
        prerequisites: [],
        source: "prof",
        misconceptions: ["smoke_puts_to_sleep"],
        exercises: ["R1", "R2"],
        visual: "step_stack",
      },
      {
        ...HONEY,
        prerequisites: [VISIT.id],
        source: "prof",
        misconceptions: ["take_everything"],
        exercises: ["R3"],
        visual: "gauge",
      },
    ],
    misconceptions: { smoke_puts_to_sleep: "La fumée endort", take_everything: "On prend tout le miel" },
  },
  "exercises.json": {
    exercises: EXERCISES.map(({ id, notion }) => ({
      id,
      notion,
      check_type: KEYS[id as keyof typeof KEYS].check_type,
      max_checks: MAX_CHECKS,
      misconceptions: [notion === VISIT.id ? "smoke_puts_to_sleep" : "take_everything"],
      source: "prof",
    })),
  },
  "chunks.json": [
    passage(
      VISIT.id,
      "definition",
      "Une **visite** est une ouverture courte de la ruche, faite pour observer.",
    ),
    passage(VISIT.id, "summary", "On ouvre peu de temps, par temps doux, en commençant par un bord."),
    passage(
      VISIT.id,
      "example",
      "Une fiche de visite, à lire dans [ce guide](https://exemple.invalid/guide) :\n\n```\ndate: 12 mai; météo: doux; cadres vus: dix; couvain: présent; reine: vue; humeur: calme\n```\n\n| Signe | Sens |\n| --- | --- |\n| Calme | Tout va bien |",
    ),
    passage(
      VISIT.id,
      "exercise",
      "**R1 (notion 1).** Nommez les trois outils que le guide pose près de la ruche.",
    ),
    {
      ...passage(VISIT.id, "exercise", "**R2 (notion 1).** Quelle matière colle les cadres ?"),
      id: `${VISIT.id}/exercise-2`,
    },
    passage(HONEY.id, "definition", "La **récolte** consiste à prendre une partie des cadres pleins."),
    passage(HONEY.id, "exercise", "**R3 (notion 2).** Comment appelle-t-on une cellule fermée ?"),
  ],
  "quiz.json": { questions: QUIZ.map(({ id, notion, text, options }) => ({ id, notion, text, options })) },
  "visuals.json": {
    visuals: [
      {
        template: "step_stack",
        notion: VISIT.id,
        title: "LA VISITE, PAS À PAS",
        min_hint_level: 0,
        chunk_ids: [`${VISIT.id}/definition-1`],
        steps: [
          { stack: [{ tag: "TOIT", text: "posé", tone: "neutral" }], caption: "La ruche est fermée." },
          { stack: [{ tag: "CADRE", text: "levé", tone: "accent" }], caption: "Un cadre du bord est levé." },
        ],
      },
      {
        template: "gauge",
        notion: HONEY.id,
        title: "CHARGE DU CHARIOT",
        min_hint_level: 0,
        chunk_ids: [`${HONEY.id}/definition-1`],
        limit: 40,
        unit: "kg",
        segments: [
          { id: "a", label: "Chariot", value: 12, removable: false },
          { id: "b", label: "Caisse de cadres", value: 34, removable: true },
        ],
      },
    ],
  },
  "solutions/answers.json": KEYS,
  "solutions/hints.json": {
    hints: Object.fromEntries(
      EXERCISES.map(({ id }) => [id, Object.fromEntries(LEVELS.map((l) => [l, textOf(`hint ${id} ${l}`)]))]),
    ),
  },
  "solutions/feedback.json": {
    feedback: {
      smoke_puts_to_sleep: { notion: VISIT.id, patterns: ["fumée endort"], text: textOf("feedback 1") },
      take_everything: { notion: HONEY.id, patterns: ["prendre tout"], text: textOf("feedback 2") },
    },
  },
  "solutions/quiz-answers.json": {
    answers: QUIZ.map(({ id, correct }) => ({ question: id, correct, why: textOf(`why ${id}`) })),
  },
};

/** Writes the course pack to a new folder. */
export function writeCourse(folder: string): void {
  mkdirSync(join(folder, "solutions"), { recursive: true });
  for (const [file, data] of Object.entries(FILES)) writeFileSync(join(folder, file), JSON.stringify(data));
}
