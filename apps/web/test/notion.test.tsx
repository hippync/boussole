// The notion page: what the course has, in its order, and nothing invented. Invented content only.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { fakeApi, json, late, ME, NO_SESSION } from "./helpers.ts";

const NOTION = "GET /api/notions/demo.b";
const course = json(200, {
  title: "Cours inventé",
  notions: ["a", "b", "c"].map((x) => ({
    id: `demo.${x}`,
    title: `Notion ${x.toUpperCase()}`,
    prerequisites: [],
    exercise_count: 0,
  })),
});
const passage = (id: string, type: string, source = "hors_cours") => ({
  id,
  type,
  source,
  text: `Passage **${id}**.`,
});
const contract = { notion: "demo.b", min_hint_level: 0, chunk_ids: ["demo.b/definition-1"] };
const pile = {
  template: "step_stack",
  title: "UNE PILE",
  ...contract,
  steps: [{ stack: [{ tag: "A", text: "Premier", tone: "neutral" }], caption: "On pose A." }],
};
const gauge = {
  template: "gauge",
  title: "UNE JAUGE",
  ...contract,
  limit: 10,
  unit: "tokens",
  segments: [{ id: "s", label: "Segment", value: 1, removable: true }],
};
const badGauge = { ...gauge, title: "JAUGE INVALIDE", limit: 0 };
const notion = {
  id: "demo.b",
  title: "Notion B",
  source: "hors_cours",
  passages: [passage("un", "definition"), passage("deux", "summary"), passage("trois", "example")],
  visuals: [pile] as unknown[],
  exercises: ["X2", "X10"],
};
type Answers = Parameters<typeof fakeApi>[0];
const open = (view: Partial<typeof notion> = {}, answers: Answers = {}, id = "demo.b") => {
  history.replaceState(null, "", `/notions/${id}`);
  const body = json(200, { ...notion, id, ...view });
  const sent = fakeApi({
    "GET /api/me": [ME],
    "GET /api/course": [course],
    [`GET /api/notions/${id}`]: [body],
    ...answers,
  });
  render(<App invitation={null} />);
  return sent;
};
const title = () => screen.findByRole("heading", { level: 1, name: "Notion B" });
const main = () => screen.getByRole("main");

it("shows the first passage, the visual, then the other passages in order", async () => {
  open();
  await title();
  expect(main().textContent).toMatch(/Passage un\..*UNE PILE.*Passage deux\..*Passage trois\./);
  expect(document.title).toBe("Notion B · Boussole");
  screen.getByText("Cours inventé");
  screen.getByText("Mode Étude");
  screen.getByText("Hors cours : sources ouvertes");
});

it("says where the notion is in the course, without claiming that the earlier ones are done", async () => {
  open();
  await title();
  screen.getByText("Notion 2 sur 3");
  const segments = [...screen.getByRole("img", { name: "Notion 2 sur 3" }).children];
  expect(segments.map((s) => s.className)).toEqual(["", "current", ""]);
});

it("links to the previous and next notion, and to each exercise", async () => {
  open();
  await title();
  const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
  expect(href("← Notion 1 : Notion A")).toBe("/notions/demo.a");
  expect(href("Notion 3 : Notion C →")).toBe("/notions/demo.c");
  expect(href("Exercice X2")).toBe("/exercices/X2");
  expect(href("Exercice X10")).toBe("/exercices/X10");
});

it.each([
  ["demo.a", ["Ouvrir le quiz", "Notion 2 : Notion B →"]],
  ["demo.c", ["Ouvrir le quiz", "← Notion 2 : Notion B"]],
])("has one neighbour only at the end of the course: %s", async (id, names) => {
  open({ exercises: [] }, {}, id);
  await title();
  const links = [...main().querySelectorAll("a")].map((a) => a.textContent);
  expect(links).toEqual(names);
  expect(screen.queryByRole("heading", { name: "Exercices" })).toBeNull();
});

it("skips a visual it does not know and an invalid one, without a trace", async () => {
  const unknown = { ...pile, template: "flow", title: "INCONNU" };
  const invalid = { ...pile, title: "INVALIDE", steps: [] };
  open({ visuals: [unknown, invalid, badGauge, null, pile] });
  await title();
  screen.getByRole("region", { name: "UNE PILE" });
  expect(main().querySelectorAll("section.card")).toHaveLength(1);
  expect(main().textContent).not.toMatch(/INCONNU|INVALIDE|JAUGE/);
});

it("shows the gauge, which saves nothing and starts afresh when the student comes back", async () => {
  const other = json(200, { ...notion, id: "demo.a", title: "Notion A" });
  const sent = open({ visuals: [pile, gauge] }, { "GET /api/notions/demo.a": [other] });
  await title();
  expect(main().textContent).toMatch(/UNE PILE.*UNE JAUGE/);
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: "Retirer Segment" }));
  screen.getByRole("button", { name: "Remettre Segment" });
  expect(sent).toHaveLength(before);
  expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  fireEvent.click(screen.getByRole("link", { name: "← Notion 1 : Notion A" }));
  await screen.findByRole("heading", { level: 1, name: "Notion A" });
  history.back();
  await title();
  screen.getByRole("button", { name: "Retirer Segment" });
});

it("names the source of a passage only when it differs from the notion's", async () => {
  open({ source: "prof", passages: [passage("un", "definition", "prof"), passage("deux", "example")] });
  await title();
  expect(screen.getAllByText("Notes du prof")).toHaveLength(1);
  expect(screen.getAllByText("Hors cours : sources ouvertes")).toHaveLength(1);
});

it("names the student's own documents", async () => {
  open({ source: "perso", passages: [passage("un", "definition", "perso")] });
  await title();
  screen.getByText("Tes documents");
});

it("shows the summary, and only it, as a card", async () => {
  open({ visuals: [] });
  await title();
  expect([...main().querySelectorAll(".card")].map((c) => c.textContent)).toEqual(["À retenirPassage deux."]);
  screen.getByRole("heading", { level: 2, name: "À retenir" });
  // The compass of the logo, not a sign that looks like a warning.
  const logo = screen.getByRole("link", { name: "Boussole" }).querySelector("svg");
  expect(logo?.innerHTML).toBeTruthy();
  expect(main().querySelector(".card svg")?.innerHTML).toBe(logo?.innerHTML);
});

const summary = (text: string) => ({ ...passage("deux", "summary"), text });
it.each([
  "**À retenir :** le fanion est rouge.",
  "**À retenir** : le fanion est rouge.",
  "À retenir : le fanion est rouge.",
  "**À retenir\u00a0:** le fanion est rouge.",
])("does not say « À retenir » twice: %s", async (text) => {
  open({ visuals: [], passages: [summary(text)] });
  await title();
  expect(main().querySelector(".card")?.textContent).toBe("À retenirle fanion est rouge.");
});

it.each([
  ["Le fanion. **À retenir :** il est rouge.", "Le fanion. À retenir : il est rouge."],
  ["À retenir par cœur : le fanion.", "À retenir par cœur : le fanion."],
  ["Voici ce qui est à retenir : le fanion.", "Voici ce qui est à retenir : le fanion."],
])("leaves the same words alone elsewhere in a summary: %s", async (text, shown) => {
  open({ visuals: [], passages: [summary(text)] });
  await title();
  expect(main().querySelector(".card")?.textContent).toBe(`À retenir${shown}`);
});

it("keeps the bold that follows a plain opening", async () => {
  open({ visuals: [], passages: [summary("À retenir : **rouge**, toujours.")] });
  await title();
  expect(main().querySelector(".card strong")?.textContent).toBe("rouge");
});

it("leaves the opening of a passage that is not a summary", async () => {
  open({ visuals: [], passages: [{ ...passage("un", "definition"), text: "À retenir : le fanion." }] });
  await title();
  expect(main().textContent).toContain("À retenir : le fanion.");
});

it("does not say that a notion with a visual only is empty", async () => {
  open({ passages: [] });
  await title();
  screen.getByRole("region", { name: "UNE PILE" });
  expect(main().textContent).not.toContain("pas encore de contenu");
});

it("says that a notion is empty when its only visual cannot be shown", async () => {
  open({ passages: [], visuals: [badGauge] });
  await title();
  screen.getByText("Cette notion n'a pas encore de contenu.");
});

it("says so when the notion has no passage", async () => {
  open({ passages: [], visuals: [] });
  await title();
  screen.getByText("Cette notion n'a pas encore de contenu.");
});

it("says it is loading", async () => {
  open({}, { [NOTION]: [late().answer] });
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Chargement…"));
});

it("says that the notion does not exist", async () => {
  open({}, { [NOTION]: [json(404, { error: "unknown_notion" })] });
  await screen.findByRole("heading", { level: 1, name: "Notion introuvable" });
  expect(screen.getByRole("link", { name: "Retour à l'accueil" }).getAttribute("href")).toBe("/");
});

it.each([NOTION, "GET /api/course"])("says that the network failed, and tries again: %s", async (path) => {
  open({}, { [path]: ["down", path === NOTION ? json(200, notion) : course] });
  await screen.findByRole("alert");
  const retry = screen.getByRole("button", { name: "Réessayer" });
  retry.focus();
  fireEvent.click(retry);
  const heading = await title();
  expect(document.activeElement).toBe(heading);
});

it("opens by itself once the student has signed in again", async () => {
  open(
    {},
    {
      [NOTION]: [NO_SESSION, json(200, notion)],
      "POST /api/auth/login": [json(200, { ok: true })],
    },
  );
  await screen.findByRole("dialog");
  fireEvent.change(screen.getByLabelText("Courriel"), { target: { value: "lea@exemple.invalid" } });
  fireEvent.change(screen.getByLabelText("Mot de passe"), { target: { value: "un-mot-de-passe" } });
  fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
  await title();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("sends an ID as one part of the address", async () => {
  history.replaceState(null, "", "/notions/a%2Fb%3Fc");
  fakeApi({
    "GET /api/me": [ME],
    "GET /api/notions/a%2Fb%3Fc": [json(404, { error: "unknown_notion" })],
  });
  render(<App invitation={null} />);
  await screen.findByRole("heading", { name: "Notion introuvable" });
});

const STATUSES = "GET /api/quizzes";
const statuses = (b: string) =>
  json(200, {
    quizzes: [
      { notion_id: "demo.a", status: "mastered" },
      { notion_id: "demo.b", status: b },
      { notion_id: "demo.c", status: "not_mastered" },
    ],
  });
const ADVICE = /^Essaie d'abord les exercices/;
const quiz = () => screen.getByRole("region", { name: "Quiz de maîtrise" });

it.each([
  ["not_taken", "Quiz à faire", "Faire le quiz", true],
  ["not_mastered", "À consolider", "Refaire le quiz", false],
  ["mastered", "Maîtrisée", "Refaire le quiz", false],
])("links to the quiz, with its status in words: %s", async (status, words, link, advised) => {
  open({}, { [STATUSES]: [statuses(status)] });
  await title();
  expect((await within(quiz()).findByRole("link", { name: link })).getAttribute("href")).toBe(
    "/notions/demo.b/quiz",
  );
  within(quiz()).getByText(words);
  expect(within(quiz()).queryByText(ADVICE) !== null).toBe(advised);
});

it("does not send to exercises that the notion does not have", async () => {
  open({ exercises: [] }, { [STATUSES]: [statuses("not_taken")] });
  await title();
  await within(quiz()).findByText("Quiz à faire");
  expect(within(quiz()).queryByText(ADVICE)).toBeNull();
});

it("shows the status of the other notions in the header, and all of them in its accessible name only", async () => {
  open({}, { [STATUSES]: [statuses("not_taken")] });
  await title();
  const progress = await screen.findByRole("img", {
    name: /^Notion 2 sur 3\. Maîtrisées\s: 1 · À consolider\s: 1 · Quiz à faire\s: 1$/,
  });
  expect(screen.queryByText(/Maîtrisées/)).toBeNull();
  const segments = [...progress.children];
  expect(segments.map((s) => s.className)).toEqual(["mastered", "current", "not_mastered"]);
});

it("statuses not loaded: the page and the link stay, and nothing is claimed", async () => {
  open({}, { [STATUSES]: ["down"] });
  await title();
  within(quiz()).getByRole("link", { name: "Ouvrir le quiz" });
  expect(document.body.textContent).not.toMatch(/Quiz à faire|Maîtrisée|À consolider/);
  expect(screen.queryByRole("alert")).toBeNull();
});
