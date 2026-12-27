// The student path of phase 5, in a real browser: invitation, notion, exercise, hints, quiz, next notion. Played by
// touch at 390 px, by mouse at 1280 px, and by keyboard alone at 1280 px. Never on a real model.
import { expect, type Locator, test } from "@playwright/test";
import {
  COMPARISON,
  HONEY,
  KNOWN_WRONG,
  markOf,
  MAX_CHECKS,
  QUIZ,
  SECRETS,
  textOf,
  TOOLS,
  UNKNOWN_WRONG,
  VISIT,
} from "./src/course.ts";
import { keyboard, pointer } from "./src/hand.ts";
import { checkHeader, checkScreen } from "./src/screen.ts";
import { newStudent, type Student } from "./src/student.ts";
import { watch } from "./src/watch.ts";

const PASSWORD = "un-mot-de-passe-inventé";
const FAKE_ANSWER = "[Réponse factice]";
const DONT_KNOW = "Je ne sais pas";

let student: Student;
test.beforeEach(async () => void (student = await newStudent()));
test.afterEach(() => student.end());

test("from the invitation to the second notion", async ({ page, context, baseURL }, { project }) => {
  const hand = project.name === "keyboard" ? keyboard(page) : pointer(project.name === "touch");
  const invitation = new Map([["the invitation's token", student.token]]);
  const seen = await watch(context, page, baseURL ?? "", new Map([...SECRETS, ...invitation]));
  /** Every screen of the path: nothing locked, and the rules of accessibility. */
  const check = async (name: string) => {
    await seen.look();
    await checkScreen(page, name);
    if (hand.kind === "keyboard")
      expect
        .soft(await page.evaluate(() => document.activeElement?.tagName), `focus, ${name}`)
        .not.toBe("BODY");
  };

  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const link = (name: string | RegExp) => page.getByRole("link", { name });
  const title = (name: string) => page.getByRole("heading", { level: 1, name, exact: true });
  const focusOn = (target: Locator) => expect(target).toBeFocused();

  await test.step("the invitation, and a detour by the sign-in page", async () => {
    await page.goto(`/#invitation=${student.token}`);
    await expect(title("Choisis ton mot de passe")).toBeVisible();
    await check("invitation");
    await hand.press(button("J'ai déjà un compte"));
    await focusOn(title("Connexion"));
    await check("sign-in");
    await hand.press(button("Revenir à mon invitation"));
    await focusOn(title("Choisis ton mot de passe"));
    await hand.write(page.getByLabel("Mot de passe", { exact: true }), PASSWORD);
    await hand.press(button("Créer mon compte"));
  });

  await test.step("the home page and its menu", async () => {
    await expect(title("Bienvenue dans Boussole")).toBeVisible();
    await expect(link(/Quiz à faire/)).toHaveCount(2);
    await expect(page.getByText("Maîtrisées : 0 · À consolider : 0 · Quiz à faire : 2")).toBeVisible();
    await check("home");
    await hand.press(button("Menu"));
    await expect(button("Se déconnecter")).toBeVisible();
    await check("home, menu open");
    await hand.press(button("Menu"));
    await expect(button("Se déconnecter")).toBeHidden();
    await hand.press(link(VISIT.title));
  });

  await test.step("the first notion", async () => {
    await focusOn(title(VISIT.title));
    await expect(page.getByText("Étape 1 sur 2")).toBeVisible();
    await expect(page.getByText("Quiz à faire", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "À retenir", exact: true })).toBeVisible();
    await expect(page.getByText(/Maîtrisées/)).toHaveCount(0);
    await check("notion");
    await hand.press(button("Suivant →"));
    await expect(page.getByText("Étape 2 sur 2")).toBeVisible();
    await check("notion, last step");
    await hand.press(button("← Précédent"));
    await expect(page.getByText("Étape 1 sur 2")).toBeVisible();
    await hand.press(link("Exercice R1"));
  });

  const ladder = page.getByRole("complementary", { name: "Indices" });
  const place = (level: number) => ladder.getByRole("listitem").filter({ hasText: `Indice ${level}` });
  const attempt = page.getByLabel("Ta tentative");
  const send = button("Soumettre ma tentative");
  const says = (name: string) => page.getByRole("heading", { name, exact: true });
  /** What the page shows of the ladder, and what the database holds. */
  const ladderIs = async (level: number, checksUsed: number) => {
    await expect(ladder.getByText("verrouillé")).toHaveCount(3 - level);
    for (let l = 1; l <= 3; l++)
      await expect(place(l)).toContainText(
        l > level ? "verrouillé" : l === level ? "débloqué" : "déjà utilisé",
      );
    await expect(ladder).toContainText(
      `Vérifications restantes : ${MAX_CHECKS - checksUsed} sur ${MAX_CHECKS}`,
    );
    const saved = await student.state("R1");
    expect(saved?.hint_level ?? 0).toBe(level);
    expect(saved?.checks_used ?? 0).toBe(checksUsed);
  };
  const submit = async (text: string, verdict: string) => {
    await hand.write(attempt, text);
    await hand.press(send);
    await focusOn(says(verdict));
  };
  /** The buttons rest for 1 s after a reply: axe leaves out a button at rest. */
  const rested = (target: Locator) => expect(target).not.toHaveAttribute("aria-disabled", "true");

  await test.step("the exercise before any attempt", async () => {
    await focusOn(title("Exercice R1"));
    await ladderIs(0, 0);
    await check("exercise");
  });

  await test.step("a wrong attempt: feedback and hint 1", async () => {
    seen.unlock("feedback 1", "hint R1 1");
    await submit(KNOWN_WRONG, "À revoir");
    await expect(page.getByText(textOf("feedback 1"))).toBeVisible();
    await expect(place(1)).toContainText(markOf("hint R1 1"));
    await ladderIs(1, 1);
    // From hint level 2 only: in the replies, the title of the comparison is still locked.
    await expect(page.getByText("Forme attendue", { exact: true })).toHaveCount(0);
    await hand.press(button("Indice 1 débloqué : le lire"));
    await focusOn(place(1));
    await rested(send);
    await check("exercise, hint 1");
  });

  await test.step("a question: an answer, no check used, no hint unlocked", async () => {
    await hand.press(button("Poser une question"));
    await focusOn(page.getByLabel("Ta question"));
    await check("exercise, question open");
    await hand.write(page.getByLabel("Ta question"), "Pourquoi le guide parle-t-il de protection ?");
    await hand.press(button("Envoyer ma question"));
    await focusOn(says("Réponse à ta question"));
    await expect(page.getByText(FAKE_ANSWER)).toBeVisible();
    await ladderIs(1, 1);
    await rested(send);
    await check("exercise, question answered");
  });

  await test.step("a second wrong attempt right away: a check, no new hint", async () => {
    await submit(KNOWN_WRONG, "À revoir");
    await expect(button("Relire l'indice 1")).toBeVisible();
    await ladderIs(1, 2);
    await seen.look();
  });

  await test.step("a wrong attempt later: hint 2 and the comparison", async () => {
    await student.letTimePass("R1");
    seen.unlock("hint R1 2", "the comparison");
    await submit(UNKNOWN_WRONG, "À revoir");
    await expect(place(2)).toContainText(markOf("hint R1 2"));
    await expect(says(COMPARISON)).toBeVisible();
    await expect(page.getByText("Forme attendue", { exact: true })).toHaveCount(3);
    await expect(page.getByText("3 éléments", { exact: true })).toHaveCount(3);
    await ladderIs(2, 3);
    await rested(send);
    await check("exercise, hint 2 and comparison");
  });

  await test.step("a reload in the middle of the ladder keeps the student's state", async () => {
    await page.reload();
    await expect(title("Exercice R1")).toBeVisible();
    await expect(place(1)).toContainText(markOf("hint R1 1"));
    await expect(place(2)).toContainText(markOf("hint R1 2"));
    await ladderIs(2, 3);
    await expect(attempt).toHaveValue(UNKNOWN_WRONG);
    // Said on the page beforehand: the comparison does not survive.
    await expect(page.getByText("Forme attendue", { exact: true })).toHaveCount(0);
    await seen.look();
  });

  await test.step("a wrong attempt of an unknown kind: the model answers, hint 3", async () => {
    await student.letTimePass("R1");
    seen.unlock("hint R1 3");
    await submit(UNKNOWN_WRONG, "À revoir");
    await expect(page.getByText(FAKE_ANSWER)).toBeVisible();
    const example = page.getByRole("region", { name: "Exemple guidé" });
    await expect(example).toContainText(markOf("hint R1 3"));
    await ladderIs(3, 4);
    await hand.press(button("Exemple guidé débloqué : le lire"));
    await focusOn(says("Exemple guidé"));
    await rested(send);
    await check("exercise, hint 3");
  });

  await test.step("the right attempt", async () => {
    // From here, the student has typed the answer.
    seen.unlock("key R1 1", "key R1 2", "key R1 3");
    await submit(TOOLS.join(", "), "Réponse juste");
    await expect(attempt).toHaveCount(0);
    await ladderIs(3, 5);
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
    await check("exercise, solved");
    await hand.press(link("Revoir la notion"));
    await focusOn(title(VISIT.title));
    await hand.press(link("Faire le quiz"));
  });

  const questions = QUIZ.filter((q) => q.notion === VISIT.id);
  const right = (q: (typeof QUIZ)[number]) => q.options[q.correct] ?? "";
  const option = (q: (typeof QUIZ)[number], name: string) =>
    page.getByRole("group", { name: q.text }).getByRole("radio", { name, exact: true });
  const validate = button("Valider mes réponses");
  /** The correction of a question names the right option and the one the student chose, and no other. */
  const corrected = async (q: (typeof QUIZ)[number], chosen: string) => {
    const card = page.getByRole("region", { name: `Question ${questions.indexOf(q) + 1} sur 3` });
    await expect(card.getByRole("listitem")).toHaveText(
      q.options.map((o) => o + (o === chosen ? "Ta réponse" : "") + (o === right(q) ? "Bonne réponse" : "")),
    );
    await expect(card).toContainText(textOf(`why ${q.id}`));
  };
  const score = (text: string) => page.getByRole("heading", { level: 2, name: text });

  const [first, second, third] = questions;
  if (!first || !second || !third) throw new Error("The quiz has 3 questions");
  const mistaken = second.options.find((o) => o !== right(second)) ?? "";

  await test.step("the quiz: nothing is sent while a question has no answer", async () => {
    await focusOn(title(`Quiz : ${VISIT.title}`));
    await check("quiz");
    // The page with the longest mode. A phone turned on its side, a tablet and a computer too.
    await checkHeader(page, project.name === "touch" ? [320, 360, 375, 390, 780] : [781, 1280]);
    await hand.choose(option(first, right(first)));
    await hand.press(validate);
    await expect(page.getByRole("alert")).toHaveText("Il manque des réponses : questions 2 et 3.");
    await check("quiz, refused");
    await hand.choose(option(second, mistaken));
    await hand.choose(option(third, DONT_KNOW));
    await seen.look();
  });

  await test.step("the correction: not mastered, the notion first, the next one open", async () => {
    seen.unlock(...questions.map((q) => `why ${q.id}`));
    await hand.press(validate);
    await focusOn(score("1 bonne réponse sur 3"));
    await corrected(first, right(first));
    await corrected(second, mistaken);
    await corrected(third, DONT_KNOW);
    await expect(page.getByRole("heading", { name: /Question 2 sur 3 : À revoir/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Question 3 sur 3 : Tu as répondu/ })).toBeVisible();
    const after = page.getByRole("region", { name: "Et maintenant ?" }).getByRole("link");
    await expect(after).toHaveText(["Revoir la notion", `Notion 2 : ${HONEY.title} →`]);
    await check("quiz, not mastered");
    await hand.press(after.first());
    await focusOn(title(VISIT.title));
    await expect(page.getByText("À consolider", { exact: true })).toBeVisible();
    await hand.press(link("Refaire le quiz"));
  });

  await test.step("the quiz again: mastered, then the second notion", async () => {
    await focusOn(title(`Quiz : ${VISIT.title}`));
    for (const q of questions) await hand.choose(option(q, right(q)));
    await hand.press(validate);
    await focusOn(score("3 bonnes réponses sur 3"));
    for (const q of questions) await corrected(q, right(q));
    await check("quiz, mastered");
    await hand.press(link(`Notion 2 : ${HONEY.title}`));
    await focusOn(title(HONEY.title));
  });

  await test.step("the second notion", async () => {
    await expect(page.getByText("Ça dépasse de 6 kg.")).toBeVisible();
    await check("second notion");
    await hand.press(button("Retirer Caisse de cadres"));
    await expect(page.getByText("Ça tient : marge de 28 kg.")).toBeVisible();
    await check("second notion, gauge changed");
    await hand.press(link("Boussole"));
    await expect(link(VISIT.title)).toContainText("Maîtrisée");
    await expect(link(HONEY.title)).toContainText("Quiz à faire");
    await expect(page.getByText("Maîtrisées : 1 · À consolider : 0 · Quiz à faire : 1")).toBeVisible();
    await check("home, one notion mastered");
  });
});
