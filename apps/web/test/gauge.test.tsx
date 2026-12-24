// Invented data only.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { Gauge } from "../src/components/Gauge.tsx";
import "./helpers.ts";

/** Narrow no-break space, between thousands. */
const N = "\u202f";
/** No-break space, before the unit. */
const U = "\u00a0";

const seg = (id: string, value: number, removable = true) => ({ id, label: `Sac ${id}`, value, removable });
const open = (limit: number, segments: ReturnType<typeof seg>[], unit = "kg") =>
  render(<Gauge title="UNE CHARGE" limit={limit} unit={unit} segments={segments} />).container;
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
/** The one live region: what a screen reader says after a change. */
const said = () => screen.getByRole("status").textContent;
const total = () => screen.getByText(/^Total/).textContent;
const pieces = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>(".gauge-bar > span")].map((s) => s.style.width);
const limitAt = (container: HTMLElement) =>
  container.querySelector<HTMLElement>(".gauge-scale")?.style.getPropertyValue("--limit");

it.each([
  ["just under", 10, [4, 5], `Ça tient : marge de 1${U}kg.`],
  ["exactly at the limit", 10, [4, 6], `Ça tient : marge de 0${U}kg.`],
  ["just over", 10, [4, 7], `Ça dépasse de 1${U}kg.`],
  ["far over", 10, [500, 510], `Ça dépasse de 1${N}000${U}kg.`],
  ["decimals exactly at the limit", 0.3, [0.1, 0.2], `Ça tient : marge de 0${U}kg.`],
  ["decimals just over", 0.3, [0.1, 0.25], `Ça dépasse de 0,05${U}kg.`],
])("compares the total with the limit: %s", (_, limit, values, message) => {
  open(
    limit,
    values.map((v, i) => seg(String(i), v)),
  );
  expect(said()).toBe(message);
  // The colour goes with the words.
  expect(screen.getByRole("status").className).toBe(message.includes("dépasse") ? "over" : "fits");
});

it("writes numbers the French way, with the unit after them", () => {
  open(1234567, [seg("A", 12600)], "tokens");
  screen.getByRole("region", { name: "UNE CHARGE" });
  expect(total()).toBe(`Total : 12${N}600${U}tokens · Limite : 1${N}234${N}567${U}tokens`);
  expect(within(screen.getByRole("list")).getByRole("listitem").textContent).toContain(`12${N}600${U}tokens`);
});

it("removes a segment and puts it back", () => {
  open(10, [seg("fixe", 6, false), seg("A", 5)]);
  expect(said()).toBe(`Ça dépasse de 1${U}kg.`);
  click("Retirer Sac A");
  expect(said()).toBe(`Sac A retiré. Ça tient : marge de 4${U}kg.`);
  expect(total()).toContain(`Total : 6${U}kg`);
  const row = screen.getAllByRole("listitem")[1];
  expect(row?.textContent).toContain("retiré");
  expect(screen.queryByRole("button", { name: "Retirer Sac A" })).toBeNull();
  click("Remettre Sac A");
  expect(said()).toBe(`Sac A remis. Ça dépasse de 1${U}kg.`);
  expect(row?.textContent).not.toContain("retiré");
});

it("removes several segments, down to nothing", () => {
  const container = open(10, [seg("A", 6), seg("B", 5), seg("C", 4)]);
  click("Retirer Sac A");
  click("Retirer Sac C");
  expect(total()).toContain(`Total : 5${U}kg`);
  click("Retirer Sac B");
  expect(total()).toContain(`Total : 0${U}kg`);
  expect(said()).toBe(`Sac B retiré. Ça tient : marge de 10${U}kg.`);
  expect(pieces(container)).toEqual([]);
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});

it("has no button when nothing can be removed", () => {
  open(10, [seg("A", 6, false), seg("B", 5, false)]);
  expect(screen.queryByRole("button")).toBeNull();
  expect(said()).toBe(`Ça dépasse de 1${U}kg.`);
});

it("lists a zero segment without drawing it", () => {
  const container = open(10, [seg("A", 5), seg("B", 0)]);
  expect(pieces(container)).toEqual(["50%"]);
  expect(screen.getAllByRole("listitem")[1]?.textContent).toContain(`0${U}kg`);
  click("Retirer Sac B");
  expect(said()).toBe(`Sac B retiré. Ça tient : marge de 5${U}kg.`);
});

it("keeps the same scale when segments are removed, so the limit does not move", () => {
  const container = open(10, [seg("A", 10), seg("B", 10), seg("C", 20)]);
  expect(limitAt(container)).toBe("25%");
  expect(pieces(container)).toEqual(["25%", "25%", "50%"]);
  click("Retirer Sac C");
  expect(limitAt(container)).toBe("25%");
  expect(pieces(container)).toEqual(["25%", "25%"]);
});

it("puts the limit at the end of the bar when everything fits from the start", () => {
  const container = open(10, [seg("A", 5)]);
  expect(limitAt(container)).toBe("100%");
  expect(pieces(container)).toEqual(["50%"]);
});

it("marks each segment as fixed or removable, in the bar and in the list", () => {
  const container = open(10, [seg("A", 6, false), seg("B", 5)]);
  const kinds = (selector: string) => [...container.querySelectorAll(selector)].map((s) => s.className);
  expect(kinds(".gauge-bar > span")).toEqual(["fixed", "removable"]);
  expect(kinds("li > .swatch")).toEqual(["swatch fixed", "swatch removable"]);
});

it("sets a removed row apart, and only that one", () => {
  open(10, [seg("A", 6), seg("B", 5)]);
  const rows = () => screen.getAllByRole("listitem").map((li) => li.className);
  click("Retirer Sac B");
  expect(rows()).toEqual(["", "off"]);
  click("Remettre Sac B");
  expect(rows()).toEqual(["", ""]);
});

it("names the limit line", () => {
  const container = open(10, [seg("A", 5)]);
  expect(container.querySelector(".gauge-limit")?.textContent).toBe("limite");
});

it("hides the bar from a screen reader: the text says it all", () => {
  const container = open(10, [seg("A", 5)]);
  expect(container.querySelector(".gauge-scale")?.getAttribute("aria-hidden")).toBe("true");
});

it("keeps the focus on the button that was used", () => {
  open(10, [seg("A", 6), seg("B", 5)]);
  const used = button("Retirer Sac A");
  used.focus();
  fireEvent.click(used);
  expect(document.activeElement).toBe(used);
  expect(button("Remettre Sac A")).toBe(used);
});

it("acts once while Enter is held down", () => {
  open(10, [seg("A", 6)]);
  // `false`: the browser is told not to click.
  expect(fireEvent.keyDown(button("Retirer Sac A"), { key: "Enter" })).toBe(true);
  expect(fireEvent.keyDown(button("Retirer Sac A"), { key: "Enter", repeat: true })).toBe(false);
});
