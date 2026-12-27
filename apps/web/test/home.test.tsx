import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { fakeApi, json, late, ME } from "./helpers.ts";

const COURSE = "GET /api/course";
const course = {
  title: "Cours inventé",
  notions: [
    { id: "demo.b", title: "Les bases", prerequisites: [], exercise_count: 1 },
    { id: "demo.a", title: "La suite", prerequisites: ["demo.b"], exercise_count: 3 },
  ],
};
const open = (...answers: Parameters<typeof fakeApi>[0][string]) => {
  fakeApi({ "GET /api/me": [ME], [COURSE]: answers });
  render(<App invitation={null} />);
};

it("lists the notions in course order, each with its link and its exercises", async () => {
  open(json(200, course));
  await screen.findByRole("heading", { name: "Cours inventé" });
  screen.getByRole("heading", { name: "Bienvenue dans Boussole", level: 1 });
  const links = within(screen.getByRole("main")).getAllByRole("link");
  expect(links.map((a) => a.getAttribute("href"))).toEqual(["/notions/demo.b", "/notions/demo.a"]);
  expect(links.map((a) => a.textContent)).toEqual(["1Les bases1 exercice", "2La suite3 exercices"]);
});

it("says so when the course has no notion", async () => {
  open(json(200, { ...course, notions: [] }));
  await screen.findByText("Ce cours n'a pas encore de notion.");
  expect(screen.queryByText(/Maîtrisées/)).toBeNull();
});

it("says it is loading", async () => {
  open(late().answer);
  await screen.findByRole("heading", { name: "Bienvenue dans Boussole" });
  expect(screen.getByRole("status").textContent).toBe("Chargement…");
});

it("says that the network failed, and tries again", async () => {
  open("down", json(200, course));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  await screen.findByRole("link", { name: /Les bases/ });
});

const STATUSES = "GET /api/quizzes";
const statuses = json(200, {
  quizzes: [
    { notion_id: "demo.a", status: "not_mastered" },
    { notion_id: "demo.b", status: "mastered" },
    { notion_id: "demo.c", status: "not_taken" },
  ],
});
const three = json(200, {
  ...course,
  notions: [...course.notions, { id: "demo.c", title: "La fin", prerequisites: [], exercise_count: 0 }],
});
const texts = () =>
  within(screen.getByRole("main"))
    .getAllByRole("link")
    .map((a) => a.textContent);

it("says the status of each notion in words", async () => {
  fakeApi({ "GET /api/me": [ME], [COURSE]: [three], [STATUSES]: [statuses] });
  render(<App invitation={null} />);
  await screen.findByText("Maîtrisée");
  screen.getByText("Maîtrisées : 1 · À consolider : 1 · Quiz à faire : 1");
  expect(texts()).toEqual([
    "1Les bases1 exerciceMaîtrisée",
    "2La suite3 exercicesÀ consolider",
    "3La fin0 exerciceQuiz à faire",
  ]);
});

it("shows the notions while the statuses are loading, without a status", async () => {
  fakeApi({ "GET /api/me": [ME], [COURSE]: [three], [STATUSES]: [late().answer] });
  render(<App invitation={null} />);
  await screen.findByRole("link", { name: /Les bases/ });
  expect(texts()[0]).toBe("1Les bases1 exercice");
  expect(document.querySelector(".quiz-status")).toBeNull();
  expect(screen.queryByText(/Maîtrisées/)).toBeNull();
  expect(screen.queryByText(/n'a pas pu être chargé/)).toBeNull();
});

it("statuses not loaded: says so, claims nothing, and tries again", async () => {
  fakeApi({ "GET /api/me": [ME], [COURSE]: [three], [STATUSES]: ["down", statuses] });
  render(<App invitation={null} />);
  await screen.findByText("L'état de tes quiz n'a pas pu être chargé.");
  expect(texts()[2]).toBe("3La fin0 exercice");
  expect(screen.queryByText(/Maîtrisées/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
  await screen.findByText("Quiz à faire");
  screen.getByText(/^Maîtrisées/);
  expect(screen.queryByText("L'état de tes quiz n'a pas pu être chargé.")).toBeNull();
});

it("one status unknown: counts nothing", async () => {
  const two = json(200, { quizzes: [{ notion_id: "demo.b", status: "mastered" }] });
  fakeApi({ "GET /api/me": [ME], [COURSE]: [three], [STATUSES]: [two] });
  render(<App invitation={null} />);
  await screen.findByText("Maîtrisée");
  expect(screen.queryByText(/Maîtrisées/)).toBeNull();
});
