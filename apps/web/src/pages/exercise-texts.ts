// Every French text the exercise page writes itself. The replies come from the server.
import type { MaxTextLength, TutorError } from "@boussole/api-types";
import { errorMessage, UNREACHABLE } from "../api.ts";

const MAX_TEXT: MaxTextLength = 4000;

export const TEXTS = {
  mode: "Mode Exercices",
  title: (id: string) => `Exercice ${id}`,
  position: (current: number, total: number) => `Exercice ${current} sur ${total}`,

  attempt: "Ta tentative",
  firstAttempt: "Écris ta réponse dans tes mots. Une réponse incomplète compte aussi.",
  nextAttempt: "Ton texte est toujours là : change seulement ce qui doit l'être.",
  submit: "Soumettre ma tentative",
  askHint: "Demander un indice",
  waiting: {
    attempts: "Boussole lit ta tentative… Ça peut prendre quelques secondes.",
    hints: "Boussole cherche un indice…",
    messages: "Boussole lit ta question… Ça peut prendre quelques secondes.",
  },

  verdict: { correct: "Réponse juste", wrong: "À revoir", not_checked: "Tentative non vérifiée" },
  rightAnswer: "Réponds à cette question pour toi-même : elle n'est pas corrigée ici.",
  comparison: {
    answer: "Ta réponse",
    expected: "Forme attendue",
    empty: "(rien)",
    right: "Juste",
    wrong: "À revoir",
    limits:
      "La forme attendue dit quel type de réponse est demandé, pas la réponse. Une partie de l'exercice peut ne pas apparaître ici.",
    leaves: "Cette comparaison disparaît si tu quittes ou recharges la page.",
  },
  noChecks:
    "Tu as utilisé toutes tes vérifications pour cet exercice. Tu peux encore relire tes indices et la notion.",
  tooEarly: "Essaie d'abord",

  hints: "Indices",
  hintsHelp:
    "Un indice peut se débloquer après une tentative à revoir. Prends le temps de réfléchir entre deux tentatives.",
  hint: (level: number) => `Indice ${level}`,
  locked: "verrouillé",
  unlocked: "débloqué",
  used: "déjà utilisé",
  newHint: (level: number) =>
    level === 3 ? "Exemple guidé débloqué : le lire" : `Indice ${level} débloqué : le lire`,
  sameHint: (level: number) => (level === 3 ? "Relire l'exemple guidé" : `Relire l'indice ${level}`),
  example: "Exemple guidé",
  exampleHelp: "Un cas semblable au tien. Sers-t'en comme modèle pour reprendre ton exercice.",
  readExample: "Lire l'exemple guidé",
  checks: (left: number, max: number) => `Vérifications restantes : ${left} sur ${max}`,

  ask: "Poser une question",
  question: "Ta question",
  questionHelp:
    "Dis ce que tu ne comprends pas. Une question n'utilise aucune vérification et ne débloque aucun indice.",
  toCheck: "Pour faire vérifier une réponse, utilise « Ta tentative ».",
  sendQuestion: "Envoyer ma question",
  noQuestion: "Écris d'abord ta question.",
  answer: "Réponse à ta question",
  refused: "Pas de réponse cette fois",
  onlyHint: "Je n'ai pas de réponse plus précise à te donner. Repars de l'indice que tu as déjà.",
  otherExercise: (id: string) => `Cette réponse porte sur l'exercice ${id}.`,

  notion: "Revoir la notion",
  previous: "Exercice précédent",
  next: "Exercice suivant",
  quiz: "Quiz de la notion",
} as const;

const ERRORS: Partial<Record<TutorError, string>> = {
  turn_in_progress: "Ta demande précédente est encore en cours. Attends quelques secondes, puis réessaie.",
  text_too_long: `Ton texte dépasse ${MAX_TEXT} caractères. Raccourcis-le, puis réessaie.`,
  unknown_exercise: "Cet exercice n'est plus disponible.",
};
const ATTEMPT_LOST =
  "Boussole n'a pas répondu. Ton texte est toujours là. Ta tentative a peut-être été reçue : regarde tes vérifications restantes avant de réessayer.";
const QUESTION_LOST = "Boussole n'a pas répondu. Ta question est toujours là : tu peux la renvoyer.";

/** A turn of the exercise, named as its route. */
export type Action = "attempts" | "hints" | "messages";

export function turnError(error: string, action: Action): string {
  if (error === UNREACHABLE && action === "attempts") return ATTEMPT_LOST;
  if (error === UNREACHABLE && action === "messages") return QUESTION_LOST;
  return ERRORS[error as TutorError] ?? errorMessage(error);
}
