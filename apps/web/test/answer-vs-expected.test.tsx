import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { AnswerVsExpected } from "../src/components/AnswerVsExpected.tsx";
import "./helpers.ts";

const RIGHT = { field: "fanion", answer: '"bleu"', expected: "texte", ok: true };
const WRONG = { field: "mât", answer: '"nord"', expected: "nombre", ok: false };
const open = (rows: (typeof RIGHT)[]) => render(<AnswerVsExpected title="UNE COMPARAISON" rows={rows} />);
const rows = () => within(screen.getByRole("list", { name: "UNE COMPARAISON" })).getAllByRole("listitem");

it("says in words which row is right and which is not", () => {
  open([RIGHT, WRONG]);
  screen.getByRole("heading", { level: 3, name: "UNE COMPARAISON" });
  expect(rows().map((r) => r.textContent)).toEqual([
    'fanionJusteTa réponse"bleu"Forme attenduetexte',
    'mâtÀ revoirTa réponse"nord"Forme attenduenombre',
  ]);
  expect(rows().map((r) => r.className)).toEqual(["", "wrong"]);
});

it("ties each value to its label", () => {
  open([WRONG]);
  expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["Ta réponse", "Forme attendue"]);
  expect(screen.getAllByRole("definition").map((d) => d.textContent)).toEqual(['"nord"', "nombre"]);
});

it.each(["", "  \n"])("says that an empty answer is empty: %j", (answer) => {
  open([{ ...WRONG, answer }]);
  expect(screen.getAllByRole("definition")[0]?.textContent).toBe("(rien)");
});

it("shows a value as it was typed: never as HTML nor Markdown", () => {
  const answer = '<b>gras</b>\n  **étoiles** `code` <img src="x">';
  open([{ ...WRONG, answer }]);
  expect(screen.getAllByRole("definition")[0]?.textContent).toBe(answer);
  expect(document.querySelector("dd *")).toBeNull();
});
