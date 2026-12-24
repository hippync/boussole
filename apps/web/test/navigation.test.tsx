// Addresses, links, and a session that ends while the student is typing.
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import { api } from "../src/api.ts";
import { App } from "../src/App.tsx";
import { Link, navigate, route } from "../src/router.tsx";
import { fakeApi, json, ME, NO_SESSION } from "./helpers.ts";

function Exercise({ id }: { id: string }) {
  const [text, setText] = useState("");
  return (
    <main>
      <h1>Exercice {id}</h1>
      <textarea aria-label="Réponse" value={text} onChange={(e) => setText(e.target.value)} />
      <button onClick={() => void api("/exercises/X1/attempts", { text })}>Envoyer</button>
      <Link to="/exercices/X2">Suivant</Link>
    </main>
  );
}
const routes = [
  route("/", () => <Link to="/notions/agents.tool_calling">Notion</Link>),
  route("/notions/:id", ({ id }) => <h1>Notion {id}</h1>),
  route("/notions/:id/quiz", ({ id }) => <h1>Quiz {id}</h1>),
  route("/exercices/:id", ({ id }) => <Exercise id={id} />),
];
const heading = (name: string) => screen.findByRole("heading", { name });
const at = (path: string) => history.replaceState(null, "", path);
const answerField = () => screen.getByLabelText("Réponse") as HTMLTextAreaElement;
const signIn = () => {
  fireEvent.change(screen.getByLabelText("Courriel"), { target: { value: "lea@exemple.invalid" } });
  fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "un-mot-de-passe" } });
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
};

it("follows a link, then Back and Forward", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} routes={routes} />);
  fireEvent.click(await screen.findByRole("link", { name: "Notion" }));
  await heading("Notion agents.tool_calling");
  expect(location.pathname).toBe("/notions/agents.tool_calling");
  history.back();
  await screen.findByRole("link", { name: "Notion" });
  history.forward();
  await heading("Notion agents.tool_calling");
});

it("starts the page afresh when only the ID changes", async () => {
  at("/exercices/X1");
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} routes={routes} />);
  await heading("Exercice X1");
  fireEvent.change(answerField(), { target: { value: "Pour X1" } });
  fireEvent.click(screen.getByRole("link", { name: "Suivant" }));
  await heading("Exercice X2");
  expect(answerField().value).toBe("");
});

it("leaves a click with a modifier key to the browser", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} routes={routes} />);
  const link = await screen.findByRole("link", { name: "Notion" });
  let handledByApp = true;
  // After React's own listener. The test DOM cannot open a tab, so the click stops here.
  window.addEventListener(
    "click",
    (e) => {
      handledByApp = e.defaultPrevented;
      e.preventDefault();
    },
    { once: true },
  );
  fireEvent.click(link, { ctrlKey: true });
  expect(handledByApp).toBe(false);
  expect(location.pathname).toBe("/");
});

it("opens the page of the address at start, as after a reload", async () => {
  at("/notions/agents.tool_calling/quiz");
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} routes={routes} />);
  await heading("Quiz agents.tool_calling");
});

it.each(["/nulle-part", "/notions/%E0%A4%A", "/notions/", "/notions/a/b"])(
  "%s is an unknown address",
  async (path) => {
    at(path);
    fakeApi({ "GET /api/me": [ME] });
    render(<App invitation={null} routes={routes} />);
    await heading("Page introuvable");
    fireEvent.click(screen.getByRole("link", { name: "Retour à l'accueil" }));
    await screen.findByRole("link", { name: "Notion" });
  },
);

it("signs in on the page asked for", async () => {
  at("/exercices/X1");
  fakeApi({ "GET /api/me": [NO_SESSION, ME], "POST /api/auth/login": [json(200, { ok: true })] });
  render(<App invitation={null} routes={routes} />);
  await heading("Connexion");
  signIn();
  await heading("Exercice X1");
  expect(location.pathname).toBe("/exercices/X1");
});

it("never navigates outside the app", () => {
  const { origin } = location;
  expect(() => navigate("//exemple.invalid/x")).toThrow();
  expect(location.origin).toBe(origin);
});

async function typeThenExpire(nextUser: string): Promise<string> {
  at("/exercices/X1");
  fakeApi({
    "GET /api/me": [ME, json(200, { user_id: nextUser, course_id: "cours-invente", role: "student" })],
    "POST /api/exercises/X1/attempts": [NO_SESSION],
    "POST /api/auth/login": [json(200, { ok: true })],
  });
  render(<App invitation={null} routes={routes} />);
  await heading("Exercice X1");
  fireEvent.change(answerField(), { target: { value: "Mon long texte" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await screen.findByRole("dialog", { name: "Ta session a expiré" });
  expect(document.activeElement).toBe(screen.getByLabelText("Courriel"));
  expect(answerField().closest("[inert]")).not.toBeNull();
  signIn();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  return answerField().value;
}

it("keeps the typed text when the session expires", async () => {
  expect(await typeThenExpire("u1")).toBe("Mon long texte");
});

it("resets the page when another account signs in", async () => {
  expect(await typeThenExpire("u2")).toBe("");
});

it("keeps the typed text when the server fails just after signing in again", async () => {
  at("/exercices/X1");
  fakeApi({
    "GET /api/me": [ME, "down", ME],
    "POST /api/exercises/X1/attempts": [NO_SESSION],
    "POST /api/auth/login": [json(200, { ok: true })],
  });
  render(<App invitation={null} routes={routes} />);
  await heading("Exercice X1");
  fireEvent.change(answerField(), { target: { value: "Mon long texte" } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
  await screen.findByRole("dialog");
  signIn();
  await screen.findByText("Boussole ne répond pas. Réessaie dans un moment.");
  expect(answerField().value).toBe("Mon long texte");
  signIn();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(answerField().value).toBe("Mon long texte");
});
