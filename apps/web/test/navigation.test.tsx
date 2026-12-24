// Addresses, links, and what a screen reader is told.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { Link, navigate, route } from "../src/router.tsx";
import { answerField, Exercise } from "./Exercise.tsx";
import { fakeApi, json, ME, NO_SESSION } from "./helpers.ts";

const routes = [
  route("/", () => <Link to="/notions/agents.tool_calling">Notion</Link>),
  route("/notions/:id", ({ id }) => <h1>Notion {id}</h1>),
  route("/notions/:id/quiz", ({ id }) => <h1>Quiz {id}</h1>),
  route("/exercices/:id", ({ id }) => <Exercise id={id} />),
];
const heading = (name: string) => screen.findByRole("heading", { name });
const at = (path: string) => history.replaceState(null, "", path);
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

it("tells a screen reader about the new page: focus on its title, and the document title", async () => {
  fakeApi({ "GET /api/me": [ME] });
  render(<App invitation={null} />);
  await heading("Bienvenue dans Boussole");
  expect(document.title).toBe("Bienvenue dans Boussole");
  act(() => navigate("/nulle-part"));
  expect(document.activeElement).toBe(await heading("Page introuvable"));
  expect(document.title).toBe("Page introuvable · Boussole");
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

it.each(["ctrlKey", "metaKey", "shiftKey", "altKey"])(
  "leaves a click with %s to the browser",
  async (key) => {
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
    fireEvent.click(link, { [key]: true });
    expect(handledByApp).toBe(false);
    expect(location.pathname).toBe("/");
  },
);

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
