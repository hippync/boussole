// The second during which the site ignores a press on purpose, with the clock of the page stopped in the middle of it: a
// slow machine sees the same. What rests is pale, shows the focus, and lets the keys work where only a pointer is stopped.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { QUIZ, VISIT } from "./src/course.ts";
import { keyboard } from "./src/hand.ts";
import { newStudent, type Student } from "./src/student.ts";

let student: Student;
test.beforeEach(async ({ page }) => {
  student = await newStudent();
  await page.clock.install();
});
test.afterEach(() => student.end());

/** From now on, a pause lasts until the test ends it. */
const stopClock = async (page: Page) => page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
const endPause = (page: Page) => page.clock.runFor(1000);
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/** How much of each control is left by its opacity and the one of the boxes around it, a check box or an option with its label. */
const opacities = (controls: Locator) =>
  controls.evaluateAll((all) =>
    all.map((control) => {
      let left = 1;
      for (let e: Element | null = control; e; e = e.parentElement)
        left *= Number(getComputedStyle(e).opacity);
      const label = control.closest("label");
      return { left, withLabel: !label || Number(getComputedStyle(label).opacity) === left };
    }),
  );
const resting = (page: Page) => page.locator("main [aria-disabled=true]");

/** These controls rest, no other does, and all are pale. */
async function checkPause(page: Page, controls: Locator, count: number): Promise<void> {
  await expect(resting(page)).toHaveCount(count);
  await expect(controls).toHaveCount(count);
  expect(await opacities(controls)).toEqual(Array(count).fill({ left: 0.6, withLabel: true }));
}

test("the forms of a link and of sign-in: pale, and the keys work at once", async ({ page }) => {
  const hand = keyboard(page);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const controls = page.locator("main").locator("button, input[type=checkbox]");
  await page.goto(`/#invitation=${student.token}`);
  await expect(title(page, "Choisis ton mot de passe")).toBeVisible();
  await expect(resting(page)).toHaveCount(0);
  await stopClock(page);
  await hand.press(button("J'ai déjà un compte"));
  await expect(title(page, "Connexion")).toBeFocused();
  await checkPause(page, controls, 3);
  const show = page.getByLabel("Afficher le mot de passe");
  await hand.reach(show);
  await page.keyboard.press("Space");
  await expect(show).toBeChecked();
  await hand.reach(button("Revenir à mon invitation"));
  await page.keyboard.press("Enter");
  await expect(title(page, "Choisis ton mot de passe")).toBeFocused();
  await checkPause(page, controls, 3);
  await page.keyboard.press("Tab");
  await page.keyboard.insertText("un-mot-de-passe-inventé");
  await hand.reach(button("Créer mon compte"));
  await expect(button("Créer mon compte")).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await expect(title(page, "Bienvenue dans Boussole")).toBeVisible();
});

test("the quiz: its options, then the ways out of its correction", async ({ page }) => {
  const hand = keyboard(page);
  await page.goto(`/#invitation=${student.token}`);
  await page.getByLabel("Mot de passe", { exact: true }).fill("un-mot-de-passe-inventé");
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await page.getByRole("link", { name: VISIT.title }).click();
  await expect(title(page, VISIT.title)).toBeVisible();
  await stopClock(page);
  await page.getByRole("link", { name: "Faire le quiz" }).click();
  await expect(title(page, `Quiz : ${VISIT.title}`)).toBeVisible();
  const options = page.getByRole("radio");
  const questions = QUIZ.filter((q) => q.notion === VISIT.id);
  await checkPause(
    page,
    options,
    questions.reduce((sum, q) => sum + q.options.length + 1, 0),
  );
  for (const q of questions)
    await hand.choose(
      page.getByRole("group", { name: q.text }).getByRole("radio", { name: "Je ne sais pas" }),
    );
  await expect(options.first()).toHaveAttribute("aria-disabled", "true");
  await endPause(page);
  await expect(resting(page)).toHaveCount(0);
  expect(new Set((await opacities(options)).map((o) => o.left))).toEqual(new Set([1]));

  await hand.press(page.getByRole("button", { name: "Valider mes réponses" }));
  const after = page.getByRole("region", { name: "Et maintenant ?" }).locator("a, button");
  await checkPause(page, after, 3);
  await hand.reach(after.last());
  await endPause(page);
  await expect(resting(page)).toHaveCount(0);
});
