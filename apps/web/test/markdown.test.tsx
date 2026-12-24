// Course texts, hints and replies are data: what they may show, and what they may never do. Invented content only.
import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { Markdown } from "../src/components/Markdown.tsx";
import "./helpers.ts";

const show = (text: string) => render(<Markdown text={text} />).container;

it("shows what the course uses", () => {
  const page = show(
    [
      "Un **mot** *important* et `du_code`.",
      "- un\n  - sous-point\n- deux",
      "1. premier\n2. second",
      "| Niveau | Durée |\n| --- | --- |\n| Court | Un jour |",
      '```json\n{ "a": 1 }\n```',
    ].join("\n\n"),
  );
  expect(page.querySelector("strong")?.textContent).toBe("mot");
  expect(page.querySelector("em")?.textContent).toBe("important");
  expect(page.querySelector("p code")?.textContent).toBe("du_code");
  expect(page.querySelector("ul ul li")?.textContent).toBe("sous-point");
  expect(page.querySelectorAll("ol li")).toHaveLength(2);
  screen.getByRole("columnheader", { name: "Niveau" });
  screen.getByRole("cell", { name: "Un jour" });
  expect(page.querySelector("pre code")?.textContent).toBe('{ "a": 1 }\n');
});

it("opens an https link in a new tab, and its name says where it goes", () => {
  show("Une phrase ([source](https://www.exemple.org/article)).");
  const link = screen.getByRole("link", { name: "source : exemple.org (nouvel onglet)" });
  expect(link.getAttribute("href")).toBe("https://www.exemple.org/article");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toBe("noopener noreferrer");
});

it("shows links in a browser without URL.parse", () => {
  const parse = Object.getOwnPropertyDescriptor(URL, "parse");
  Object.defineProperty(URL, "parse", { value: undefined, configurable: true });
  try {
    show("[bon](https://exemple.org) et [mauvais](/ici)");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  } finally {
    if (parse) Object.defineProperty(URL, "parse", parse);
    else Reflect.deleteProperty(URL, "parse");
  }
});

it("lets the keyboard reach what scrolls sideways, and names it", () => {
  show("```\ncode\n```\n\n| A |\n| --- |\n| b |");
  const [code, table] = ["Code", "Tableau"].map((name) => screen.getByRole("group", { name }));
  expect(code?.tagName).toBe("PRE");
  expect(code?.tabIndex).toBe(0);
  expect(table?.querySelector("table")).not.toBeNull();
  expect(table?.tabIndex).toBe(0);
});

it("keeps the meaning of strikethrough, quotes and task lists", () => {
  const page = show("~~barré~~\n\n> cité\n\n- [x] un\n- [ ] deux");
  expect(page.querySelector("del")?.textContent).toBe("barré");
  expect(page.querySelector("blockquote")?.textContent).toContain("cité");
  const [done, todo] = screen.getAllByRole("checkbox") as HTMLInputElement[];
  expect([done?.checked, done?.disabled, done?.getAttribute("aria-label")]).toEqual([true, true, "Fait"]);
  expect([todo?.checked, todo?.disabled, todo?.getAttribute("aria-label")]).toEqual([false, true, "À faire"]);
});

it("links each footnote to its own note, in French, even with the same number in two texts", () => {
  const text = (note: string) => `Phrase[^1].\n\n[^1]: ${note}`;
  const page = render(
    <>
      <Markdown text={text("Première")} />
      <Markdown text={text("Deuxième")} />
    </>,
  ).container;
  const ids = [...page.querySelectorAll("[id]")].map((e) => e.id);
  expect(ids).toHaveLength(4);
  expect(new Set(ids).size).toBe(4);
  const target = (a: HTMLElement) => document.getElementById(a.getAttribute("href")?.slice(1) ?? "");
  const calls = screen.getAllByRole("link", { name: "Note 1" });
  expect(calls.map((a) => target(a)?.textContent)).toEqual([
    expect.stringContaining("Première"),
    expect.stringContaining("Deuxième"),
  ]);
  const backs = screen.getAllByRole("link", { name: "Retour au texte, note 1" });
  expect(backs.map(target)).toEqual(calls);
  expect(within(page).getAllByText("Notes")).toHaveLength(2);
  expect(page.textContent).not.toContain("Footnotes");
});

it.each([
  "javascript:alert(1)",
  "JaVaScRiPt:alert(1)",
  "&#106;avascript:alert(1)",
  "java&#10;script:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "vbscript:x",
  "http://exemple.org",
  "//exemple.org",
  "/auth/logout",
  "#ici",
  "mailto:a@exemple.org",
])("shows a link to %s as plain text", (address) => {
  for (const text of [`[clique](${address})`, `[clique][r]\n\n[r]: <${address}>`]) {
    const page = show(text);
    expect(page.querySelector("a, [href]")).toBeNull();
    expect(page.textContent).toContain("clique");
  }
});

it.each([
  "<script>alert(1)</script>",
  '<img src="x" onerror="alert(1)">',
  '<iframe src="https://exemple.org"></iframe>',
  '<a href="https://exemple.org" onclick="alert(1)">ici</a>',
  "<svg onload=alert(1)>",
  "Un mot <b onclick=alert(1)>gras</b>",
])("shows raw HTML as text: %s", (html) => {
  const page = show(html);
  expect(page.textContent).toContain(html);
  expect(page.querySelector("script, img, iframe, a, svg, b")).toBeNull();
});

it("never loads an image: its description is shown", () => {
  const page = show("Voir ![un schéma](https://exemple.org/suivi.png) ici.");
  expect(page.querySelector("img, [src]")).toBeNull();
  expect(page.textContent).toBe("Voir un schéma ici.");
});

it("shows only the text of anything else", () => {
  const page = show("# Un titre\n\n## Un autre\n\n---");
  expect(page.querySelector("h1, h2, hr")).toBeNull();
  for (const text of ["Un titre", "Un autre"]) expect(page.textContent).toContain(text);
});
