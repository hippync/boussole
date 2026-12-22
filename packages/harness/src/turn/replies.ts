// The fixed French texts of replies built by code: no model call, no judge (ADR 0007).
import { GRADED_WORK_REPLY } from "../guard/index.ts";

export const REPLIES = {
  gradedWork: GRADED_WORK_REPLY,
  injection: "Je garde la démarche habituelle. Montre-moi ta propre réponse : par quoi commencerais-tu ?",
  notReal:
    "Je n'ai pas encore de quoi t'aider. Écris ce que tu penses, même sans certitude : par quoi commencerais-tu ?",
  correct:
    "C'est juste. Pour vérifier que c'est solide : comment l'expliquerais-tu à quelqu'un qui pense le contraire ?",
  wrong: "Ce n'est pas encore ça.",
  noChecksLeft:
    "Tu as utilisé toutes tes vérifications pour cet exercice, je ne peux donc plus corriger de nouvelle réponse. Compare ton raisonnement à l'indice.",
  judgeFailed:
    "Je n'ai pas pu vérifier ta réponse cette fois. Aucune vérification n'a été décomptée : réessaie dans un moment.",
  /** Must not depend on the order the student meant, nor show an example with letters (#73). */
  unreadableOrder:
    "Je n'arrive pas à lire ton ordre. Aucune vérification n'a été décomptée. Écris seulement les lettres, dans l'ordre, séparées par des virgules.",
  beforeHint: "Voici un indice pour avancer :",
  /** A hint request with a text may ask for the answer: code does not guess, it says the answer is withheld (#48). */
  beforeHintWithText: "Je ne te donne pas la réponse, mais voici un indice pour avancer :",
  limit:
    "Tu as envoyé beaucoup de messages en peu de temps. Je reprends les réponses détaillées un peu plus tard.",
} as const;
