import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { StepStack } from "../src/components/StepStack.tsx";
import "./helpers.ts";

const A = { tag: "A", text: "Premier", tone: "neutral" as const };
const B = { tag: "B", text: "Deuxième", tone: "accent" as const };
const steps = [
  { stack: [A], caption: "On pose A." },
  { stack: [A, B], caption: "On ajoute B." },
  { stack: [A], caption: "On retire B." },
];
const open = () => render(<StepStack title="UNE PILE" steps={steps} />);
const button = (name: RegExp) => screen.getByRole("button", { name });
const next = () => fireEvent.click(button(/Suivant/));
const previous = () => fireEvent.click(button(/Précédent/));
/** What is on screen: the other steps are only there to reserve their height. */
const items = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((li) => li.textContent);
const said = () => screen.getAllByRole("status").map((s) => s.textContent);

it("shows one complete state per step, forward and back", () => {
  open();
  screen.getByRole("region", { name: "UNE PILE" });
  expect(items()).toEqual(["APremier"]);
  next();
  expect(items()).toEqual(["APremier", "BDeuxième (élément clé)"]);
  next();
  expect(items()).toEqual(["APremier"]);
  previous();
  expect(items()).toHaveLength(2);
});

it("sets the key element apart", () => {
  open();
  next();
  const classes = within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((li) => li.className);
  expect(classes).toEqual(["neutral", "accent"]);
});

it("tells a screen reader the step and its caption", () => {
  open();
  expect(said()).toEqual(["Étape 1 sur 3", "On pose A."]);
  next();
  expect(said()).toEqual(["Étape 2 sur 3", "On ajoute B."]);
});

it("stops at both ends, and the button keeps the focus", () => {
  open();
  const back = button(/Précédent/);
  expect(back.getAttribute("aria-disabled")).toBe("true");
  previous();
  expect(said()[0]).toBe("Étape 1 sur 3");
  const forward = button(/Suivant/);
  forward.focus();
  next();
  next();
  next();
  expect(said()[0]).toBe("Étape 3 sur 3");
  expect(forward.getAttribute("aria-disabled")).toBe("true");
  expect(back.getAttribute("aria-disabled")).toBe("false");
  expect(document.activeElement).toBe(forward);
  expect((forward as HTMLButtonElement).disabled).toBe(false);
});
