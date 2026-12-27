// Every French text about the quiz, on its page and on the home and notion pages. Questions, options and explanations come from the server.
import type { QuizError } from "@boussole/api-types";
import { errorMessage, UNREACHABLE } from "../api.ts";
import type { Status } from "../quiz-status.ts";

export const TEXTS = {
  mode: "Quiz de maîtrise",
  status: { not_taken: "Quiz à faire", not_mastered: "À consolider", mastered: "Maîtrisée" },
  counts: (statuses: Status[]) => {
    const count = (status: Status) => statuses.filter((s) => s === status).length;
    return `Maîtrisées\u00a0: ${count("mastered")} · À consolider\u00a0: ${count("not_mastered")} · Quiz à faire\u00a0: ${count("not_taken")}`;
  },
  statusesNotLoaded: "L'état de tes quiz n'a pas pu être chargé.",
  open: {
    not_taken: "Faire le quiz",
    not_mastered: "Refaire le quiz",
    mastered: "Refaire le quiz",
    unknown: "Ouvrir le quiz",
  },
  exercisesFirst: "Essaie d'abord les exercices : c'est là qu'on apprend. Le quiz sert ensuite à vérifier.",

  place: (notion: number, questions: number) =>
    `Fin de la notion ${notion} · ${questions} question${questions > 1 ? "s" : ""}`,
  position: (notion: number, total: number) => `Notion ${notion} sur ${total}`,
  title: (notion: string) => `Quiz : ${notion}`,
  intro:
    "Ce quiz sert à vérifier, pas à te noter. Si tu ne sais pas, dis-le : c'est plus utile qu'une réponse au hasard.",
  none: { title: "Pas encore de quiz", text: "Cette notion n'a pas encore de quiz." },

  question: (current: number, total: number) => `Question ${current} sur ${total}`,
  dontKnow: "Je ne sais pas",
  submit: "Valider mes réponses",
  waiting: "Boussole corrige ton quiz…",
  missing: (numbers: number[]) =>
    numbers.length === 1
      ? `Il manque une réponse : question ${numbers[0]}.`
      : `Il manque des réponses : questions ${numbers.slice(0, -1).join(", ")} et ${numbers.at(-1)}.`,
  answerThis: "Choisis une réponse, ou «\u00a0Je ne sais pas\u00a0».",
  changed:
    "Le quiz a changé pendant que tu répondais. Rien n'a été enregistré. Voici les nouvelles questions.",
  changedNotLoaded:
    "Le quiz a changé et les nouvelles questions n'ont pas pu être chargées. Rien n'a été enregistré. Réessaie dans un moment.",

  score: (score: number, total: number) =>
    `${score} bonne${score > 1 ? "s" : ""} réponse${score > 1 ? "s" : ""} sur ${total}`,
  advice: (mastered: boolean, last: boolean) =>
    mastered
      ? last
        ? "Notion maîtrisée. C'était la dernière du cours : bravo !"
        : "Notion maîtrisée. Tu peux passer à la suivante."
      : `Cette notion n'est pas encore solide, et c'est utile de le savoir. Lis la correction, puis revois la notion${last ? "" : " avant de continuer"}.`,
  verdict: { right: "Juste", wrong: "À revoir", unknown: "Tu as répondu «\u00a0Je ne sais pas\u00a0»" },
  yours: "Ta réponse",
  correct: "Bonne réponse",

  after: "Et maintenant ?",
  notion: "Revoir la notion",
  next: (number: number, title: string) => `Notion ${number} : ${title} →`,
  all: "Voir toutes les notions",
  again: "Refaire le quiz",
  latestCounts: "Si tu refais le quiz, c'est ton dernier résultat qui compte.",
} as const;

const ERRORS: Record<string, string> = {
  // The sign-in form has its own text for this one.
  bad_request: errorMessage(UNREACHABLE),
  unknown_notion: "Ce quiz n'est plus disponible.",
  [UNREACHABLE]:
    "Boussole n'a pas répondu. Tes réponses ont peut-être été enregistrées. Tes choix sont toujours là : tu peux valider de nouveau.",
} satisfies Partial<Record<QuizError | typeof UNREACHABLE, string>>;

export const submitError = (error: string): string => ERRORS[error] ?? errorMessage(error);
