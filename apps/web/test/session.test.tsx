// A session that ends or changes while a page is open: nothing typed is lost, nothing crosses from one account to another.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { navigate, route } from "../src/router.tsx";
import { answerField, Exercise } from "./Exercise.tsx";
import { fakeApi, json, late, ME, me, NEVER, NO_SESSION } from "./helpers.ts";

const ATTEMPTS = "POST /api/exercises/X1/attempts";
const LOGIN = "POST /api/auth/login";
const LOGOUT = "POST /api/auth/logout";
const OK = json(200, { ok: true });
const DOWN = "Boussole ne répond pas. Réessaie dans un moment.";
const TEXT = "Mon long texte";
const routes = [route("/", () => <Exercise id="X1" />)];
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const sentTo = (sent: { path: string }[], path: string) => sent.filter((s) => s.path === path).length;
const settle = () => act(() => new Promise((done) => setTimeout(done, 20)));
const noDialog = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const comeBack = () => fireEvent.focus(window);

/** The page of u1, with a text typed in it. */
async function typing(answers: Parameters<typeof fakeApi>[0], pages = routes) {
  const sent = fakeApi(answers);
  render(<App invitation={null} routes={pages} />);
  await screen.findByRole("heading", { name: "Exercice X1" });
  answerField().focus();
  fireEvent.change(answerField(), { target: { value: TEXT } });
  return sent;
}
function signIn() {
  fireEvent.change(screen.getByLabelText("Courriel"), { target: { value: "lea@exemple.invalid" } });
  fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "un-mot-de-passe" } });
  click("Se connecter");
}

it("opens a dialog over the page when the session expired, and keeps the typed text", async () => {
  await typing({ "GET /api/me": [ME], [ATTEMPTS]: [NO_SESSION], [LOGIN]: [OK] });
  click("Envoyer");
  const dialog = await screen.findByRole("dialog", { name: "Ta session a expiré" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(document.activeElement).toBe(screen.getByLabelText("Courriel"));
  expect(answerField().closest("[inert]")).not.toBeNull();
  signIn();
  await noDialog();
  expect(answerField().value).toBe(TEXT);
  expect(document.activeElement).toBe(answerField());
});

it("starts afresh when another account signs in from the dialog", async () => {
  await typing({ "GET /api/me": [ME, me("u2")], [ATTEMPTS]: [NO_SESSION], [LOGIN]: [OK] });
  click("Envoyer");
  await screen.findByRole("dialog");
  signIn();
  await noDialog();
  expect(answerField().value).toBe("");
});

it("keeps the typed text when the server fails just after signing in again", async () => {
  await typing({ "GET /api/me": [ME, "down", ME], [ATTEMPTS]: [NO_SESSION], [LOGIN]: [OK] });
  click("Envoyer");
  await screen.findByRole("dialog");
  signIn();
  expect((await screen.findByRole("alert")).textContent).toBe(DOWN);
  signIn();
  await noDialog();
  expect(answerField().value).toBe(TEXT);
});

it.each(["focus", "visibilitychange"])(
  "resets the page on %s when another tab changed the account",
  async (event) => {
    await typing({ "GET /api/me": [ME, me("u2")] });
    if (event === "focus") comeBack();
    else fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(answerField().value).toBe(""));
  },
);

it("keeps the page when the account is the same, or when the check fails", async () => {
  await typing({ "GET /api/me": [ME, ME, "down"] });
  comeBack();
  await settle();
  comeBack();
  await settle();
  expect(answerField().value).toBe(TEXT);
  expect(document.activeElement).toBe(answerField());
});

it("sends nothing from the old page while the check runs, nor after it found another account", async () => {
  const { answer, arrive } = late();
  const sent = await typing({ "GET /api/me": [ME, answer], [ATTEMPTS]: [OK], [LOGOUT]: [OK] });
  comeBack();
  click("Envoyer");
  await settle();
  expect(sentTo(sent, "/api/exercises/X1/attempts")).toBe(0);
  arrive(me("u2"));
  await waitFor(() => expect(answerField().value).toBe(""));
  await settle();
  expect(sentTo(sent, "/api/exercises/X1/attempts")).toBe(0);
});

it("sends once the check confirmed the account", async () => {
  const { answer, arrive } = late();
  const sent = await typing({ "GET /api/me": [ME, answer], [ATTEMPTS]: [OK] });
  comeBack();
  click("Envoyer");
  arrive(ME);
  await waitFor(() => expect(sentTo(sent, "/api/exercises/X1/attempts")).toBe(1));
});

it("checks again before sending when the last check failed, and sends nothing if it still fails", async () => {
  const sent = await typing({ "GET /api/me": [ME, "down"], [ATTEMPTS]: [OK] });
  comeBack();
  await settle();
  click("Envoyer");
  await screen.findByText(DOWN);
  expect(sentTo(sent, "/api/exercises/X1/attempts")).toBe(0);
  expect(answerField().value).toBe(TEXT);
});

it("closes the dialog when the same account signed in again in another tab", async () => {
  await typing({ "GET /api/me": [ME, ME], [ATTEMPTS]: [NO_SESSION] });
  click("Envoyer");
  await screen.findByRole("dialog");
  comeBack();
  await noDialog();
  expect(answerField().value).toBe(TEXT);
});

it("ignores a 401 that arrives after signing in again", async () => {
  const { answer, arrive } = late();
  await typing({ "GET /api/me": [ME], [ATTEMPTS]: [answer, NO_SESSION], [LOGIN]: [OK] });
  click("Envoyer");
  await settle();
  click("Envoyer");
  await screen.findByRole("dialog");
  signIn();
  await noDialog();
  arrive(NO_SESSION);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(answerField().value).toBe(TEXT);
});

it.each([
  ["another account", me("u2")],
  ["no session", NO_SESSION],
])("ignores an old /me answer (%s) that arrives after a newer one", async (_, old) => {
  const { answer, arrive } = late();
  await typing({ "GET /api/me": [ME, answer, ME] });
  comeBack();
  comeBack();
  await settle();
  arrive(old);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(answerField().value).toBe(TEXT);
});

it("does not come back to the account that just signed out", async () => {
  const { answer, arrive } = late();
  fakeApi({ "GET /api/me": [ME, ME, answer], [LOGOUT]: [OK] });
  history.replaceState(null, "", "/nulle-part");
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Page introuvable" });
  comeBack();
  await settle();
  click("Menu");
  click("Se déconnecter");
  comeBack();
  await screen.findByRole("heading", { name: "Connexion" });
  expect(location.pathname).toBe("/");
  arrive(ME);
  await settle();
  screen.getByRole("heading", { name: "Connexion" });
});

it("does not sign out the account another tab opened", async () => {
  const { answer, arrive } = late();
  const sent = fakeApi({ "GET /api/me": [ME, answer], [LOGOUT]: [OK] });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  comeBack();
  click("Menu");
  click("Se déconnecter");
  arrive(me("u2"));
  await settle();
  expect(sentTo(sent, "/api/auth/logout")).toBe(0);
  screen.getByRole("heading", { name: "Bienvenue dans Boussole" });
});

it("sends as soon as a newer check answers, when the one it waited for never does", async () => {
  const sent = await typing({ "GET /api/me": [ME, NEVER, ME], [ATTEMPTS]: [OK] });
  comeBack();
  click("Envoyer");
  await settle();
  expect(sentTo(sent, "/api/exercises/X1/attempts")).toBe(0);
  comeBack();
  await waitFor(() => expect(sentTo(sent, "/api/exercises/X1/attempts")).toBe(1));
});

it("gives up on a check that never answers", async () => {
  vi.useFakeTimers();
  try {
    fakeApi({ "GET /api/me": [NEVER] });
    render(<App invitation={null} routes={routes} />);
    await act(() => vi.advanceTimersByTimeAsync(4900));
    screen.getByText("Chargement…");
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(screen.getByRole("alert").textContent).toBe(DOWN);
  } finally {
    vi.useRealTimers();
  }
});

it("starts afresh when the server says the account changed", async () => {
  const sent = await typing({
    "GET /api/me": [ME, me("u2")],
    [ATTEMPTS]: [json(409, { error: "account_changed" })],
  });
  click("Envoyer");
  await waitFor(() => expect(answerField().value).toBe(""));
  expect(sent.find((s) => s.method === "POST")?.user).toBe("u1");
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each([
  ["another account's page replaced it", [me("u2")]],
  ["the first account came back since", [me("u2"), ME]],
])("sends nothing more from a page that is gone: %s", async (_, next) => {
  const { answer, arrive } = late();
  const sent = await typing({
    "GET /api/me": [ME, ...next],
    "POST /api/first": [answer],
    "POST /api/second": [OK],
  });
  click("Envoyer deux fois");
  await settle();
  for (let i = 0; i < next.length; i++) {
    comeBack();
    await settle();
  }
  expect(answerField().value).toBe("");
  arrive(OK);
  await settle();
  expect(sentTo(sent, "/api/first")).toBe(1);
  expect(sentTo(sent, "/api/second")).toBe(0);
});

it("a 401 that arrives after a newer check found the session expired says so to the page", async () => {
  const { answer, arrive } = late();
  await typing({ "GET /api/me": [ME, NO_SESSION], [ATTEMPTS]: [answer] });
  click("Envoyer");
  await settle();
  comeBack();
  await screen.findByRole("dialog");
  arrive(NO_SESSION);
  // Not the message of a request that can be sent again.
  await screen.findByText("Ta session a expiré. Reconnecte-toi.");
  expect(screen.queryByText(DOWN)).toBeNull();
});

const PLAIN = "Reconnecte-toi pour continuer.";
const TEXT_KEPT = "Reconnecte-toi : ton texte est toujours là.";
it.each([
  ["/", PLAIN],
  ["/notions/demo.b", PLAIN],
  ["/nulle-part", PLAIN],
  ["/exercices/X1", TEXT_KEPT],
  ["/notions/demo.b/quiz", "Reconnecte-toi : tes choix sont toujours là."],
])("the expired-session dialog promises only what the page keeps: %s", async (path, note) => {
  history.replaceState(null, "", path);
  const course = {
    title: "Cours inventé",
    notions: [{ id: "demo.b", title: "Notion B", prerequisites: [] }],
  };
  fakeApi({ "GET /api/me": [ME, NO_SESSION], "GET /api/course": [json(200, course)] });
  render(<App invitation={null} />);
  await settle();
  comeBack();
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(/^Reconnecte-toi/).textContent).toBe(note);
});

it("after a detour by an invitation, the dialog has the way back and promises nothing", async () => {
  await typing({ "GET /api/me": [ME], [ATTEMPTS]: [NO_SESSION], [LOGIN]: [OK] }, [
    route("/", () => <Exercise id="X1" />, TEXT_KEPT),
  ]);
  click("Envoyer");
  await screen.findByText(TEXT_KEPT);
  expect(screen.queryByRole("button", { name: "Revenir à mon invitation" })).toBeNull();
  location.hash = "invitation=jeton-invente";
  fireEvent.click(await screen.findByRole("button", { name: "J'ai déjà un compte" }));
  within(await screen.findByRole("dialog", { name: "Ta session a expiré" })).getByText(PLAIN);
  click("Revenir à mon invitation");
  await screen.findByRole("heading", { name: "Choisis ton mot de passe" });
  click("J'ai déjà un compte");
  await screen.findByRole("dialog");
  signIn();
  await noDialog();
  // Not "Un compte est déjà ouvert": the invitation is forgotten.
  await screen.findByRole("heading", { name: "Exercice X1" });
});

it("a click in the expired-session dialog works at once", async () => {
  await typing({ "GET /api/me": [ME], [ATTEMPTS]: [NO_SESSION], [LOGIN]: [OK] });
  click("Envoyer");
  await screen.findByRole("dialog");
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }), { detail: 1 });
  await noDialog();
});

it.each([
  [
    "an unknown exercise",
    "/exercices/X9",
    { "GET /api/exercises/X9": [json(404, { error: "unknown_exercise" })] },
  ],
  [
    "the quiz of an unknown notion",
    "/notions/demo.z/quiz",
    { "GET /api/quizzes/demo.z": [json(404, { error: "unknown_notion" })] },
  ],
])(
  "the dialog promises nothing over %s, then does again on a page that keeps something",
  async (_, path, answers) => {
    history.replaceState(null, "", path);
    fakeApi({ "GET /api/me": [ME, NO_SESSION, ME, NO_SESSION], ...answers });
    render(<App invitation={null} />);
    await screen.findByRole("heading", { name: /introuvable$/ });
    comeBack();
    within(await screen.findByRole("dialog")).getByText(PLAIN);
    comeBack();
    await noDialog();
    act(() => navigate("/exercices/X1"));
    await settle();
    comeBack();
    within(await screen.findByRole("dialog")).getByText(TEXT_KEPT);
  },
);

it("a refusal under an expired session is said in the dialog", async () => {
  await typing({
    "GET /api/me": [ME],
    [ATTEMPTS]: [NO_SESSION],
    "POST /api/auth/invitations/accept": [json(400, { error: "invalid_invitation" })],
  });
  click("Envoyer");
  await screen.findByRole("dialog");
  location.hash = "invitation=jeton-invente";
  fireEvent.click(await screen.findByRole("button", { name: "Créer mon compte" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("alert").textContent).toMatch(/^Ce lien n'est plus valide/);
});
