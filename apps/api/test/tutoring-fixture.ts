// A throwaway course with made-up exercises, keys, hints and feedback, and an API whose model and judge are scripted.
import { connect, env } from "@boussole/db";
import { createCourse, dropCourse, testEmail } from "../../../test/fixtures.ts";
import type { Quiz } from "../../../packages/harness/src/checks/quiz.ts";
import { answeringProvider } from "../../../packages/harness/src/loop/provider.ts";
import { createTutor, type TutorDeps } from "../../../packages/harness/src/turn/index.ts";
import { createApp } from "../src/app.ts";
import { invite, noQuiz, post, sessionCookie } from "./helpers.ts";

export const owner = connect(env("DATABASE_URL"));
export const appSql = connect(env("APP_DATABASE_URL"));
export const harness = connect(env("HARNESS_DATABASE_URL"));

/** Unique texts, so finding one in a reply is a leak. */
export const SECRETS = {
  X1: "harness_runtime",
  X2: "critere-secret-du-bareme",
  X3a: "valeur-secrete-alpha",
  X3b: "valeur-secrete-beta",
};
export const X4_SET = ["membre-nord", "membre-sud", "membre-est", "membre-ouest"];
export const hint = (exercise: string, level: number) => `indice ${exercise} niveau ${level}`;
export const FEEDBACK = "Tu confonds celui qui demande et celui qui agit.";
/** Matches the feedback pattern of `m1`. */
export const KNOWN_WRONG = "Je pense que le modèle exécute tout seul la commande.";
export const UNKNOWN_WRONG = "Je pense que c'est la base de données qui répond.";
export const MAX_CHECKS = 3;

export const STATEMENTS = {
  X1: "Qui lance réellement la commande demandée, une fois la requête reçue par le serveur principal ?",
  X2: "Expliquez pourquoi une conversation précédente disparaît quand une nouvelle fenêtre est ouverte demain.",
  X3: "a) Quelle couleur porte le premier fanion ? b) Quelle couleur porte le second fanion ?",
  X4: "Nommez les quatre points de repère utilisés par le guide.",
};
const KEYS = {
  X1: { check_type: "exact", expected: SECRETS.X1 },
  X2: { check_type: "rubric", rubric: [SECRETS.X2] },
  X4: { check_type: "set", expected: X4_SET },
  X3: {
    check_type: "per_item",
    items: { a: { type: "exact", expected: SECRETS.X3a }, b: { type: "exact", expected: SECRETS.X3b } },
  },
};

/** A unit vector along one axis: `axis(1)` is the embedding of X1's statement. */
export const axis = (n: number) => Array.from({ length: 1024 }, (_, i) => (i === n ? 1 : 0));

export async function tutoringCourse(): Promise<{ course: string; drop: () => Promise<void> }> {
  const course = await createCourse(owner);
  await owner`INSERT INTO misconceptions (course_id, id, label) VALUES (${course}, 'm1', 'Idée fausse')`;
  for (const [i, id] of (["X1", "X2", "X3", "X4"] as const).entries()) {
    const notion = `notion-${id}`;
    await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions)
                VALUES (${course}, ${notion}, 'Notion de test', 'prof', '{}', '{}')`;
    await owner`INSERT INTO exercises (course_id, id, notion_id, check_type, misconceptions, max_checks, source)
                VALUES (${course}, ${id}, ${notion}, ${KEYS[id].check_type}, '{m1}', ${MAX_CHECKS}, 'prof')`;
    const chunk = (chunkId: string, type: string, text: string) => owner`
      INSERT INTO chunks (course_id, id, notion_id, type, source, section, text, embedding)
      VALUES (${course}, ${chunkId}, ${notion}, ${type}, 'prof', 'Section', ${text},
              ${`[${axis(i + 1).join(",")}]`}::vector)`;
    await chunk(`${id}/exercise`, "exercise", `**${id} (notion ${i + 1}).** ${STATEMENTS[id]}`);
    await chunk(`${id}/definition`, "definition", `Un passage du cours sur la notion ${i + 1}.`);
    await owner`INSERT INTO solutions.answer_keys (course_id, exercise_id, check_type, answer)
                VALUES (${course}, ${id}, ${KEYS[id].check_type}, ${owner.json(KEYS[id])})`;
    for (const level of [1, 2, 3])
      await owner`INSERT INTO solutions.written_hints (course_id, exercise_id, level, body)
                  VALUES (${course}, ${id}, ${level}, ${hint(id, level)})`;
  }
  await owner`INSERT INTO solutions.feedback (course_id, misconception_id, body, patterns, notion_id)
              VALUES (${course}, 'm1', ${FEEDBACK}, ${owner.json(["modele execute"])}, 'notion-X1')`;
  return {
    course,
    drop: async () => {
      await owner`DELETE FROM misconceptions WHERE course_id = ${course}`;
      await dropCourse(owner, course);
    },
  };
}

export type Script = (userMessage: string) => string | Promise<string>;
export const phrase = (phrasing: string, chunk_ids: string[] = []) => JSON.stringify({ phrasing, chunk_ids });
export const PASS = JSON.stringify({ bloquer: false, motif: "aucun" });
export const BLOCK = JSON.stringify({ bloquer: true, motif: "solution" });

/** Answers every call with `script` and keeps the user message of each. */
export function scripted(script: Script) {
  const sent: string[] = [];
  const provider = answeringProvider((message) => {
    sent.push(message);
    return script(message);
  });
  return { provider, sent };
}

/** The judge's default: a reply passes, an attempt is real, every criterion of a one-criterion rubric is `met`. */
export const judgeScript =
  (met = false): Script =>
  (m) =>
    m.includes("Indice permis")
      ? PASS
      : JSON.stringify({ tentative: true, ...(m.includes("Critères") ? { criteres: [met] } : {}) });

export function api(
  over: { model?: Script; judge?: Script; embed?: TutorDeps["embed"]; quiz?: Quiz } & Partial<
    Pick<TutorDeps, "budgetMs" | "gradedWork" | "now" | "harness" | "log" | "observe" | "provider">
  > = {},
) {
  const { model: modelScript, judge: judgeOf, quiz = noQuiz, ...rest } = over;
  const model = scripted(modelScript ?? (() => phrase("Regarde qui reçoit la demande.")));
  const judge = scripted(judgeOf ?? judgeScript());
  const tutor = createTutor({
    harness,
    app: appSql,
    provider: model.provider,
    judge: { provider: judge.provider },
    embed: async () => axis(1),
    log: () => {},
    ...rest,
  });
  return { app: createApp(appSql, tutor, quiz), model, judge };
}

/** A new invited student, signed in: the session cookie and the user ID. */
export async function student(app: ReturnType<typeof createApp>, course: string) {
  const token = await invite(owner, { email: testEmail(), course });
  const cookie = sessionCookie(
    await post(app, "/auth/invitations/accept", { token, password: "un-mot-de-passe" }),
  );
  const me = (await (await app.request("/me", { headers: { cookie } })).json()) as { user_id: string };
  return { cookie, id: me.user_id };
}

export async function setState(
  user: string,
  course: string,
  exercise: string,
  state: { hint_level?: number; checks_used?: number; leak_score?: number },
): Promise<void> {
  const { hint_level = 0, checks_used = 0, leak_score = 0 } = state;
  await owner`
    INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level, attempts, checks_used, leak_score)
    VALUES (${user}, ${course}, ${exercise}, ${hint_level}, ${checks_used}, ${checks_used}, ${leak_score})`;
}
export const traces = (user: string) => owner`SELECT * FROM traces WHERE user_id = ${user} ORDER BY id`;
export const endAll = () => Promise.all([owner.end(), appSql.end(), harness.end()]);
