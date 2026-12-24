// Sign-in, invitation, sign-out: what the student sees for each answer of the /auth routes.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { takeInvitation } from "../src/invitation.ts";
import { fakeApi, json, late, ME, NO_SESSION } from "./helpers.ts";

const LOGIN = "POST /api/auth/login";
const ACCEPT = "POST /api/auth/invitations/accept";
const DOWN = "Boussole ne répond pas. Réessaie dans un moment.";
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

async function signIn() {
  await screen.findByRole("heading", { name: "Connexion" });
  type("Courriel", "lea@exemple.invalid");
  type("Mot de passe", "un-mot-de-passe");
  click("Se connecter");
}

it("signs in, lands on the home page and signs out", async () => {
  const sent = fakeApi({
    "GET /api/me": [NO_SESSION, ME],
    [LOGIN]: [json(200, { ok: true })],
    "POST /api/auth/logout": [json(200, { ok: true })],
  });
  render(<App invitation={null} />);
  await signIn();
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  expect(JSON.parse(sent[1]?.body ?? "")).toEqual({
    email: "lea@exemple.invalid",
    password: "un-mot-de-passe",
  });

  click("Menu");
  click("Se déconnecter");
  await screen.findByRole("heading", { name: "Connexion" });
});

it.each([
  ["invalid_credentials", 401, "Courriel ou mot de passe incorrect."],
  ["bad_request", 400, "Remplis tous les champs."],
  ["no_single_course", 409, "Ton compte n'est pas relié à un cours. Écris à la personne qui t'a invité."],
  ["something_new", 500, DOWN],
])("sign-in: %s", async (error, status, message) => {
  fakeApi({ "GET /api/me": [NO_SESSION], [LOGIN]: [json(status, { error })] });
  render(<App invitation={null} />);
  await signIn();
  expect((await screen.findByRole("alert")).textContent).toBe(message);
});

it("says so when the server cannot be reached at sign-in", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION], [LOGIN]: ["down"] });
  render(<App invitation={null} />);
  await signIn();
  expect((await screen.findByRole("alert")).textContent).toBe(DOWN);
});

it("does not show the sign-in page when the server cannot be reached at start, and can retry", async () => {
  fakeApi({ "GET /api/me": ["down", ME] });
  render(<App invitation={null} />);
  await screen.findByText(DOWN);
  expect(screen.queryByLabelText("Courriel")).toBeNull();
  click("Réessayer");
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
});

it("stays signed in, and says so, when sign-out fails", async () => {
  fakeApi({ "GET /api/me": [ME], "POST /api/auth/logout": ["down"] });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  click("Menu");
  click("Se déconnecter");
  expect((await screen.findByRole("alert")).textContent).toBe(DOWN);
  screen.getByRole("heading", { name: "Bienvenue dans Boussole" });
});

it("opens and closes the menu, which holds sign-out only", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} />);
  const menu = await screen.findByRole("button", { name: "Menu" });
  expect(menu.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(menu);
  expect(menu.getAttribute("aria-expanded")).toBe("true");
  expect(document.querySelectorAll("#menu a, #menu button")).toHaveLength(1);
  fireEvent.keyDown(menu, { key: "Escape" });
  expect(menu.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(menu);
  fireEvent.click(menu);
  fireEvent.pointerDown(document.body);
  expect(menu.getAttribute("aria-expanded")).toBe("false");
});

it.each(["/", "//", "//autre.invalid/", "/une/page"])("takes the token out of the address at %s", (path) => {
  history.replaceState(null, "", `${location.origin}${path}#invitation=jeton-invente`);
  const before = history.length;
  expect(takeInvitation()).toBe("jeton-invente");
  expect(location.href).not.toContain("jeton");
  expect(history.length).toBe(before);
  expect(takeInvitation()).toBeNull();
});

it("sends the form once, however many times it is submitted", async () => {
  const { answer, arrive } = late();
  const sent = fakeApi({ "GET /api/me": [NO_SESSION], [LOGIN]: [answer] });
  render(<App invitation={null} />);
  await signIn();
  click("Se connecter");
  click("Se connecter");
  arrive(json(401, { error: "invalid_credentials" }));
  await screen.findByRole("alert");
  expect(sent.filter((s) => s.path === "/api/auth/login")).toHaveLength(1);
});

it("asks a signed-in student to sign out before using an invitation", async () => {
  const sent = fakeApi({ "GET /api/me": [ME], "POST /api/auth/logout": [json(200, { ok: true })] });
  render(<App invitation="jeton-invente" />);
  await screen.findByRole("heading", { name: "Un compte est déjà ouvert" });
  expect(screen.queryByLabelText("Mot de passe")).toBeNull();
  click("Se déconnecter");
  await screen.findByRole("heading", { name: "Choisis ton mot de passe" });
  expect(sent.map((s) => s.path)).toContain("/api/auth/logout");
});

it("can keep the open account instead of the invitation", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation="jeton-invente" />);
  await screen.findByRole("heading", { name: "Un compte est déjà ouvert" });
  click("Garder ce compte");
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
});

it("accepts an invitation: the token goes in the body only", async () => {
  const sent = fakeApi({ "GET /api/me": [NO_SESSION, ME], [ACCEPT]: [json(200, { ok: true })] });
  render(<App invitation="jeton-invente" />);
  await screen.findByRole("heading", { name: "Choisis ton mot de passe" });
  type("Mot de passe", "un-mot-de-passe");
  click("Créer mon compte");
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  const accept = sent.find((s) => s.path.endsWith("/accept"));
  expect(JSON.parse(accept?.body ?? "")).toEqual({ token: "jeton-invente", password: "un-mot-de-passe" });
  expect(sent.map((s) => s.path).join()).not.toContain("jeton");
  expect(localStorage.length + sessionStorage.length).toBe(0);
});

it("reads an invitation opened in a tab where the app already runs", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  location.hash = "invitation=jeton-invente";
  await screen.findByRole("heading", { name: "Un compte est déjà ouvert" });
  expect(location.href).not.toContain("jeton");
});

it.each([
  ["weak_password", 400, "Choisis un mot de passe d'au moins 10 caractères."],
  [
    "invalid_invitation",
    400,
    "Ce lien n'est plus valide : il a expiré ou a déjà servi. Si tu as déjà un compte, connecte-toi. Sinon, demande un nouveau lien.",
  ],
  ["account_exists", 409, "Un compte existe déjà pour cette invitation. Connecte-toi."],
])("invitation: %s", async (error, status, message) => {
  fakeApi({ "GET /api/me": [NO_SESSION], [ACCEPT]: [json(status, { error })] });
  render(<App invitation="jeton-invente" />);
  await screen.findByRole("heading", { name: "Choisis ton mot de passe" });
  type("Mot de passe", "court");
  click("Créer mon compte");
  expect((await screen.findByRole("alert")).textContent).toBe(message);
  click("J'ai déjà un compte");
  await screen.findByRole("heading", { name: "Connexion" });
});

it("can show the password", async () => {
  fakeApi({ "GET /api/me": [NO_SESSION] });
  render(<App invitation="jeton-invente" />);
  const field = await screen.findByLabelText("Mot de passe");
  expect(field.getAttribute("type")).toBe("password");
  fireEvent.click(screen.getByLabelText("Afficher le mot de passe"));
  await waitFor(() => expect(field.getAttribute("type")).toBe("text"));
});
