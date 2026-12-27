// The checks of the focus, of the targets and of the fields, on small pages made for them: what nobody can see or press is found out.
import { expect, test } from "@playwright/test";
import { focusNotShown } from "./src/hand.ts";
import { paleFields, smallTargets } from "./src/screen.ts";

const page44 = (css: string, body: string) =>
  `<!doctype html><style>body { background: #fff } button { width: 60px; height: 60px; ${css} }</style>${body}`;
const BUTTON = "<button>x</button>";

const FOCUS: [name: string, css: string, shown: boolean, body?: string][] = [
  ["a blue outline", "outline: 3px solid #2457d6", true],
  ["no outline", "outline: none", false],
  ["a thin outline", "outline: 1px solid #2457d6", false],
  ["a transparent outline", "outline: 3px solid transparent", false],
  ["an almost transparent outline", "outline: 3px solid rgb(0 0 0 / 5%)", false],
  ["an outline of the colour behind it", "outline: 3px solid #fff", false],
  ["an outline close to the colour behind it", "outline: 3px solid #eee", false],
  [
    "an outline of the colour of the box around",
    "outline: 3px solid #2457d6",
    false,
    `<div style="background: #2457d6">${BUTTON}</div>`,
  ],
  ["a blue outline on a pale element", "outline: 3px solid #2457d6; opacity: 0.6", false],
  ["a black outline on a pale element", "outline: 3px solid #14171f; opacity: 0.6", true],
  [
    "a blue outline in a pale box",
    "outline: 3px solid #2457d6",
    false,
    `<div style="opacity: 0.6">${BUTTON}</div>`,
  ],
  ["an element with opacity 0", "outline: 3px solid #2457d6; opacity: 0", false],
  [
    "an element in a box with opacity 0",
    "outline: 3px solid #2457d6",
    false,
    `<div style="opacity: 0">${BUTTON}</div>`,
  ],
  [
    "an element without a size",
    "outline: 3px solid #2457d6; width: 0; height: 0; padding: 0; border: 0",
    false,
  ],
  [
    "an element cut to nothing",
    "outline: 3px solid #2457d6; position: absolute; clip-path: inset(50%)",
    false,
  ],
];
for (const [name, css, shown, body = BUTTON] of FOCUS)
  test(`focus on ${name}: ${shown ? "shown" : "not shown"}`, async ({ page }) => {
    await page.setContent(page44(css, body));
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { includeHidden: true })).toBeFocused();
    const found = await page.evaluate(focusNotShown);
    if (shown) expect(found).toBeNull();
    else expect(found).toContain("<button");
  });

const LAYER = `<div style="position: fixed; inset: 0; background: #0003"></div>`;
const TARGETS: [name: string, body: string, problems: RegExp[]][] = [
  ["a large button", BUTTON, []],
  ["a large button below the screen", `<div style="height: 3000px"></div>${BUTTON}`, []],
  ["a small button", `<button style="height: 40px">x</button>`, [/BUTTON "x" 60\.0 x 40\.0/]],
  ["a button under a layer", BUTTON + LAYER, [/BUTTON "x" is covered/]],
  ["a small custom check box", `<span role="checkbox" tabindex="0">x</span>`, [/SPAN "x"/]],
  [
    "a check box in a large label",
    `<label style="display: block; padding: 20px"><input type="checkbox">x</label>`,
    [],
  ],
  ["a small link in a course text", `<p class="markdown"><a href="#">x</a></p>`, []],
  [
    "a small button in a course text",
    `<p class="markdown"><button style="height: 40px">x</button></p>`,
    [/BUTTON/],
  ],
];
for (const [name, body, problems] of TARGETS)
  test(`target: ${name}`, async ({ page }) => {
    await page.setContent(page44("", body));
    expect(await page.evaluate(smallTargets)).toEqual(problems.map((p) => expect.stringMatching(p)));
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });

const FIELDS: [name: string, body: string, problems: RegExp[]][] = [
  ["a dark border", `<input style="border: 1px solid #7d8596">`, []],
  ["a pale border", `<input style="border: 1px solid #d5d9e1">`, [/INPUT "" 1\.41/]],
  ["a pale border on a text area", `<textarea style="border: 1px solid #d5d9e1"></textarea>`, [/TEXTAREA/]],
  ["no border", `<input style="border: 0">`, [/no border/]],
  [
    "a border that only shows against the inside",
    `<div style="background: #888"><input style="border: 1px solid #7d8596; background: #fff"></div>`,
    [/INPUT/],
  ],
  [
    "a pale quiz option",
    `<label style="border: 1px solid #d5d9e1"><input type="radio">x</label>`,
    [/INPUT "" 1\.41/],
  ],
  [
    "a pale quiz option at rest",
    `<label style="border: 1px solid #d5d9e1"><input type="radio" aria-disabled="true">x</label>`,
    [],
  ],
];
for (const [name, body, problems] of FIELDS)
  test(`field: ${name}`, async ({ page }) => {
    await page.setContent(page44("", body));
    expect(await page.evaluate(paleFields)).toEqual(problems.map((p) => expect.stringMatching(p)));
  });
