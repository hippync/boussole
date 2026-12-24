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
