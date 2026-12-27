// The page of a reset link: a new password for an account that exists. It shares the invitation's rules (auth.test.tsx).
import { act, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { takeInvitation, takeReset } from "../src/invitation.ts";
import { route } from "../src/router.tsx";
import { answerField, Exercise } from "./Exercise.tsx";
import { fakeApi, json, late, ME, me, NO_SESSION } from "./helpers.ts";

const RESET = "POST /api/auth/password-reset";
const ACCEPT = "POST /api/auth/invitations/accept";
const LOGIN = "POST /api/auth/login";
const LOGOUT = "POST /api/auth/logout";
const OK = json(200, { ok: true });
const REFUSED = json(400, { error: "invalid_reset" });
const DOWN = "Boussole ne répond pas. Réessaie dans un moment.";
const NOT_VALID =
  "Ce lien n'est plus valide : il a expiré, a déjà servi ou a été remplacé. Si tu viens de changer ton mot de passe, connecte-toi avec le nouveau. Sinon, demande un autre lien à la personne qui t'a invité.";
const FORGOTTEN = "Mot de passe oublié ? Écris à la personne qui t'a invité.";
const REMEMBER = "Je me souviens de mon mot de passe";
const BACK = "Revenir au nouveau mot de passe";
const SAVE = "Enregistrer et me connecter";
const TITLE = "Choisis un nouveau mot de passe";

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));
const title = (name: string) => screen.findByRole("heading", { name });
const form = () => title(TITLE);
const home = () => title("Bienvenue dans Boussole");
const openPage = (token = "jeton-invente") => render(<App invitation={null} reset={token} />);
const save = () => {
  type("Mot de passe", "un-mot-de-passe");
  click(SAVE);
};
const signIn = () => {
  type("Courriel", "lea@exemple.invalid");
  type("Mot de passe", "un-mot-de-passe");
  click("Se connecter");
};
const signOut = async () => {
  click("Menu");
  click("Se déconnecter");
  await title("Connexion");
};
/** A link opened in the tab where the app already runs. */
const openLink = async (fragment: string) => {
  location.hash = fragment;
  await waitFor(() => expect(location.href).not.toContain("jeton"));
  await settle();
};
const tokens = (sent: { path: string; body: string }[], path = "/api/auth/password-reset") =>
  sent.filter((s) => s.path === path).map((s) => (JSON.parse(s.body) as { token: string }).token);
const nothingLeft = () => {
  expect(screen.queryByRole("button", { name: BACK })).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
};

it.each(["/", "//autre.invalid/", "/une/page"])("takes the token out of the address at %s", (path) => {
  history.replaceState(null, "", `${location.origin}${path}#reinitialisation=jeton-invente`);
  const before = history.length;
  expect(takeInvitation()).toBeNull();
  expect(takeReset()).toBe("jeton-invente");
  expect(location.href).not.toContain("jeton");
  expect(history.length).toBe(before);
  expect(takeReset()).toBeNull();
});

it("saves the new password and lands on the home page; the token goes in the body only", async () => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [RESET]: [OK], [LOGOUT]: [OK] });
  const logged = (["log", "info", "warn", "error", "debug"] as const).map((name) => vi.spyOn(console, name));
  history.replaceState(null, "", "/#reinitialisation=jeton-invente");
  render(<App invitation={takeInvitation()} reset={takeReset()} />);
  await form();
  expect(document.title).toBe(`${TITLE} · Boussole`);
  screen.getByText("Ta progression ne change pas. Tes autres sessions seront fermées.");
  screen.getByText("Au moins 10 caractères.");
  expect(document.documentElement.outerHTML).not.toContain("jeton");
  save();
  await home();
  const request = sent.find((s) => s.path === "/api/auth/password-reset");
  expect(JSON.parse(request?.body ?? "")).toEqual({ token: "jeton-invente", password: "un-mot-de-passe" });
  expect(sent.map((s) => s.path).join()).not.toContain("jeton");
  expect(location.href + JSON.stringify(history.state)).not.toContain("jeton");
  expect(localStorage.length + sessionStorage.length).toBe(0);
  expect(JSON.stringify(logged.map((spy) => spy.mock.calls.map(String)))).not.toContain("jeton");
  logged.forEach((spy) => spy.mockRestore());
  await signOut();
  nothingLeft();
});

it("a refused link opens the sign-in page, which says so, with no way back", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION, ME], [RESET]: [REFUSED], [LOGIN]: [OK], [LOGOUT]: [OK] });
  openPage();
  await form();
  save();
  const heading = await title("Connexion");
  expect(screen.getByRole("alert").textContent).toBe(NOT_VALID);
  expect(document.activeElement).toBe(heading);
  expect(screen.queryByRole("button", { name: BACK })).toBeNull();
  signIn();
  await home();
  await signOut();
  nothingLeft();
});

it.each([
  ["weak_password", 400, "Choisis un mot de passe d'au moins 10 caractères."],
  ["bad_request", 400, "Remplis tous les champs."],
  ["no_single_course", 409, "Ton compte n'est pas relié à un cours. Écris à la personne qui t'a invité."],
  ["internal", 500, DOWN],
])("%s keeps the link: trying again works", async (error, status, message) => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [RESET]: [json(status, { error }), "down", OK] });
  openPage();
  await form();
  for (const says of [message, DOWN]) {
    save();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(says));
    await form();
  }
  save();
  await home();
  expect(tokens(sent)).toEqual(["jeton-invente", "jeton-invente", "jeton-invente"]);
});

it("goes to the sign-in page and back, and forgets the link once signed in", async () => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [LOGIN]: [OK], [LOGOUT]: [OK] });
  openPage();
  await form();
  const before = history.length;
  click(REMEMBER);
  expect(document.activeElement).toBe(await title("Connexion"));
  expect(screen.queryByRole("button", { name: "Revenir à mon invitation" })).toBeNull();
  click(BACK);
  expect(document.activeElement).toBe(await form());
  expect(history.length).toBe(before);
  click(REMEMBER);
  await title("Connexion");
  signIn();
  await home();
  expect(tokens(sent)).toEqual([]);
  await signOut();
  nothingLeft();
});

it.each(["Se déconnecter", "Garder ce compte"])("an account already open: %s", async (choice) => {
  fakeApi({ "GET /api/me": [ME], [LOGOUT]: [OK] });
  openPage();
  await title("Un compte est déjà ouvert");
  screen.getByText("Déconnecte-toi d'abord pour choisir un nouveau mot de passe.");
  expect(screen.queryByLabelText("Mot de passe")).toBeNull();
  click(choice);
  if (choice === "Se déconnecter") return void (await form());
  await home();
  await signOut();
  nothingLeft();
});

it("the invitation keeps its own sentence when an account is open", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation="jeton-invente" />);
  await title("Un compte est déjà ouvert");
  screen.getByText("Déconnecte-toi d'abord pour utiliser cette invitation.");
});

it("the newest link wins, of either kind, with an empty form", async () => {
  const sent = fakeApi({
    "GET /api/me": [NO_SESSION, ME],
    [RESET]: [json(400, { error: "weak_password" }), OK],
  });
  openPage();
  await form();
  save();
  await screen.findByRole("alert");
  await openLink("reinitialisation=jeton-suivant");
  await form();
  expect(screen.queryByRole("alert")).toBeNull();
  expect((screen.getByLabelText("Mot de passe") as HTMLInputElement).value).toBe("");
  await openLink("invitation=jeton-autre");
  await title("Choisis ton mot de passe");
  click("J'ai déjà un compte");
  await title("Connexion");
  await openLink("reinitialisation=jeton-dernier");
  await form();
  save();
  await home();
  expect(tokens(sent)).toEqual(["jeton-invente", "jeton-dernier"]);
  expect(tokens(sent, "/api/auth/invitations/accept")).toEqual([]);
});

it.each([
  ["reinitialisation", RESET, TITLE],
  ["invitation", ACCEPT, "Choisis ton mot de passe"],
])("a late refusal of the first link leaves the second one alone: %s", async (kind, _, heading) => {
  const { answer, arrive } = late();
  fakeApi({ "GET /api/me": [NO_SESSION], [RESET]: [answer] });
  openPage();
  await form();
  save();
  await openLink(`${kind}=jeton-suivant`);
  arrive(REFUSED);
  await settle();
  await title(heading);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("sends once, however many times it is submitted, and ignores a held Enter", async () => {
  const { answer, arrive } = late();
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [RESET]: [answer] });
  openPage();
  await form();
  const held = createEvent.keyDown(screen.getByLabelText("Mot de passe"), { key: "Enter", repeat: true });
  fireEvent(screen.getByLabelText("Mot de passe"), held);
  expect(held.defaultPrevented).toBe(true);
  save();
  click(SAVE);
  click(SAVE);
  arrive(OK);
  await home();
  expect(tokens(sent)).toHaveLength(1);
});

it("the second click of a double click does nothing on the form that just opened", async () => {
  const resting = () => button(BACK).getAttribute("aria-disabled") === "true";
  const shown = () => screen.getByRole("heading", { level: 1 }).textContent;
  fakeApi({ "GET /api/me": [NO_SESSION] });
  openPage();
  await form();
  // From here, time passes only when the test says so.
  vi.useFakeTimers();
  try {
    click(REMEMBER);
    expect(shown()).toBe("Connexion");
    await act(() => vi.advanceTimersByTimeAsync(900));
    expect(resting()).toBe(true);
    fireEvent.click(button(BACK), { detail: 1 });
    expect(shown()).toBe("Connexion");
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(resting()).toBe(false);
    fireEvent.click(button(BACK), { detail: 1 });
    expect(shown()).toBe(TITLE);
  } finally {
    vi.useRealTimers();
  }
});

it("over an expired session, the same student finds the typed text again", async () => {
  fakeApi({
    "GET /api/me": [ME],
    "POST /api/exercises/X1/attempts": [NO_SESSION],
    [RESET]: [OK],
  });
  render(<App invitation={null} routes={[route("/", () => <Exercise id="X1" />)]} />);
  await title("Exercice X1");
  sessionStorage.setItem("boussole:draft:u1:X1", "Mon texte");
  fireEvent.change(answerField(), { target: { value: "Mon texte" } });
  click("Envoyer");
  within(await screen.findByRole("dialog")).getByText(FORGOTTEN);
  await openLink("reinitialisation=jeton-invente");
  await form();
  save();
  await title("Exercice X1");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(sessionStorage.getItem("boussole:draft:u1:X1")).toBe("Mon texte");
  sessionStorage.clear();
});

it("the sign-in page says who to ask, without a link or a form", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION] });
  render(<App invitation={null} />);
  await title("Connexion");
  expect(screen.getByText(FORGOTTEN).tagName).toBe("P");
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Se connecter"]);
});

it("forgets the link when another tab signed in meanwhile", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION, me("u2")], [LOGOUT]: [OK] });
  openPage();
  await form();
  click(REMEMBER);
  await title("Connexion");
  fireEvent.focus(window);
  await home();
  await signOut();
  nothingLeft();
});
