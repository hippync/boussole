// A forgotten password, in a real browser: the owner's link, a new password, the same progress, and every older session
// closed. By touch at 390 px, by mouse at 1280 px, and by keyboard alone at 1280 px.
import { expect, type Page, test } from "@playwright/test";
import { SECRETS, VISIT } from "./src/course.ts";
import { keyboard, pointer } from "./src/hand.ts";
import { checkScreen } from "./src/screen.ts";
import { newStudent, type Student } from "./src/student.ts";
import { watch } from "./src/watch.ts";

const OLD = "un-mot-de-passe-inventé";
const NEW = "un-autre-mot-de-passe-inventé";

let student: Student;
test.beforeEach(async () => void (student = await newStudent()));
test.afterEach(() => student.end());

const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const password = (page: Page) => page.getByLabel("Mot de passe", { exact: true });

test("from a forgotten password to the same progress", async ({ page, context, browser, baseURL }, {
  project,
}) => {
  const hand = project.name === "keyboard" ? keyboard(page) : pointer(project.name === "touch");
  const { viewport, hasTouch, isMobile } = project.use;
  const anotherBrowser = async () =>
    (
      await browser.newContext({ baseURL, viewport, hasTouch, isMobile, locale: "fr-CA" } as Parameters<
        typeof browser.newContext
      >[0])
    ).newPage();

  const older = await anotherBrowser();
  await test.step("an account with a mastered quiz, open in another browser", async () => {
    await older.goto(`/#invitation=${student.token}`);
    await password(older).fill(OLD);
    await button(older, "Créer mon compte").click();
    await expect(title(older, "Bienvenue dans Boussole")).toBeVisible();
    await student.master(VISIT.id);
  });

  const link = await student.resetLink();
  const seen = await watch(context, page, baseURL ?? "", new Map([...SECRETS, ["the link's token", link]]));

  await test.step("the link: its form, and nothing of the token left, even after Back", async () => {
    await page.goto("/");
    await expect(page.getByText("Mot de passe oublié ? Écris à la personne qui t'a invité.")).toBeVisible();
    await page.goto(`/#reinitialisation=${link}`);
    await expect(title(page, "Choisis un nouveau mot de passe")).toBeVisible();
    await seen.look();
    await checkScreen(page, "new password");
    await page.goBack();
    await expect(title(page, "Choisis un nouveau mot de passe")).toBeVisible();
    await seen.look();
  });

  await test.step("the new password opens the same account", async () => {
    await hand.write(password(page), NEW);
    await hand.press(button(page, "Enregistrer et me connecter"));
    await expect(title(page, "Bienvenue dans Boussole")).toBeVisible();
    await expect(page.getByRole("link", { name: VISIT.title })).toContainText("Maîtrisée");
    await seen.look();
  });

  await test.step("the other browser is signed out", async () => {
    await older.getByRole("link", { name: VISIT.title }).click();
    await expect(older.getByRole("dialog", { name: "Ta session a expiré" })).toBeVisible();
  });

  await test.step("the link has served", async () => {
    const third = await anotherBrowser();
    await third.goto(`/#reinitialisation=${link}`);
    await password(third).fill(NEW);
    await button(third, "Enregistrer et me connecter").click();
    await expect(title(third, "Connexion")).toBeFocused();
    await expect(third.getByRole("alert")).toContainText("Ce lien n'est plus valide");
    await checkScreen(third, "refused link");
    await third.context().close();
  });
  await older.context().close();
});
