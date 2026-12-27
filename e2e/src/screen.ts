// What every screen must respect: axe, targets of 44 px, fields that can be seen, no sideways scroll. All findings of a run are reported, so a
// failure here does not stop the path.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { COURSE } from "./course.ts";

const SERIOUS = ["serious", "critical"];

export async function checkScreen(page: Page, name: string): Promise<void> {
  const { violations, incomplete } = await new AxeBuilder({ page }).analyze();
  const told = (rules: typeof violations) =>
    rules.map((r) => `${r.id} (${r.impact}): ${r.nodes.map((n) => n.target.join(" ")).join(", ")}`);
  expect.soft(told(violations.filter((v) => SERIOUS.includes(v.impact ?? ""))), `axe, ${name}`).toEqual([]);
  // Not serious, or for a person to decide: in the output only.
  for (const line of told(violations.filter((v) => !SERIOUS.includes(v.impact ?? ""))))
    console.log(`axe, ${name}, not serious: ${line}`);
  for (const line of told(incomplete)) console.log(`axe, ${name}, undecided: ${line}`);

  expect.soft(await page.evaluate(smallTargets), `targets under 44 px or covered, ${name}`).toEqual([]);
  expect.soft(await page.evaluate(paleFields), `fields hard to see, ${name}`).toEqual([]);
  expect.soft(await sideways(page), `sideways scroll, ${name}`).toBe(0);
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Up to this width, the header is the one of a phone: no course name, and a menu button without its word. */
const PHONE = 780;

/** The header of the page on screen, at each width: logo, mode and menu on one line, and nothing cut or pushed out. */
export async function checkHeader(page: Page, widths: number[]): Promise<void> {
  const before = page.viewportSize();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    const header = page.getByRole("banner");
    const phone = width <= PHONE;
    const items = [
      header.getByRole("link", { name: "Boussole", exact: true }),
      header.getByText(/^(Mode|Quiz) /),
      header.getByRole("button", { name: "Menu", exact: true }),
    ];
    const boxes = [];
    for (const item of items) {
      await expect(item, `header, ${width} px`).toBeVisible();
      const box = await item.boundingBox();
      if (box) boxes.push({ left: box.x, right: box.x + box.width, middle: box.y + box.height / 2 });
    }
    const [logo, mode, menu] = boxes;
    if (!logo || !mode || !menu) throw new Error("The header lacks an item");
    expect
      .soft(
        [mode.middle - logo.middle, menu.middle - logo.middle].map((gap) => Math.abs(Math.round(gap))),
        `one line, ${width} px`,
      )
      .toEqual([0, 0]);
    expect
      .soft(logo.right <= mode.left && mode.right <= menu.left && menu.right <= width, `apart, ${width} px`)
      .toBe(true);
    // The mode itself stays on one line.
    expect.soft((await items[1]?.boundingBox())?.height, `mode, ${width} px`).toBeLessThan(40);
    expect.soft((await header.boundingBox())?.height, `header height, ${width} px`).toBeLessThanOrEqual(88);
    await expect
      .soft(header.getByText(COURSE.title), `course name, ${width} px`)
      .toBeVisible({ visible: !phone });
    await expect
      .soft(header.getByText("Menu", { exact: true }), `menu word, ${width} px`)
      .toBeVisible({ visible: !phone });
    expect.soft(await sideways(page), `sideways scroll, ${width} px`).toBe(0);
  }
  if (before) await page.setViewportSize(before);
}

/**
 * Runs in the page. Fields and quiz options whose border is under 3:1 (WCAG 1.4.11) against their inside or what is
 * around them. Not those at rest or closed. Plain colours only.
 */
export function paleFields(): string[] {
  const rgba = (color: string) => {
    const [r = 0, g = 0, b = 0, a = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
    return { rgb: [r, g, b], a };
  };
  const luminance = (rgb: number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.map((v) =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (x: number[], y: number[]) => {
    const [light = 0, dark = 0] = [luminance(x), luminance(y)].sort((m, n) => n - m);
    return (light + 0.05) / (dark + 0.05);
  };
  const behind = (element: Element | null): number[] => {
    for (let e = element; e; e = e.parentElement) {
      const { rgb, a } = rgba(getComputedStyle(e).backgroundColor);
      if (a > 0) return rgb;
    }
    return [255, 255, 255];
  };
  return [...document.querySelectorAll<HTMLElement>("input, textarea, select")].flatMap((control) => {
    if (!control.checkVisibility({ visibilityProperty: true })) return [];
    if (control.closest(".markdown") || control.matches(":disabled, [aria-disabled=true]")) return [];
    // The browser draws a check box and a small circle itself; the option around the circle is what a student sees.
    if (control.matches("[type=checkbox]")) return [];
    const field = control.matches("[type=radio]") ? control.closest("label") : control;
    if (!field) return [];
    const { borderTopColor, borderTopStyle, borderTopWidth } = getComputedStyle(field);
    const { rgb, a } = rgba(borderTopColor);
    const drawn = borderTopStyle !== "none" && parseFloat(borderTopWidth) >= 1 && a === 1;
    const least = Math.min(contrast(rgb, behind(field)), contrast(rgb, behind(field.parentElement)));
    return drawn && least >= 3
      ? []
      : [`${control.tagName} "${control.id}" ${drawn ? least.toFixed(2) : "no border"}`];
  });
}

/**
 * Runs in the page. Targets under 44 px, or whose middle is under something else. A radio button or a check box counts
 * with its label. A link inside a course text is exempt.
 */
export function smallTargets(): string[] {
  const ROLES = [
    "button",
    "link",
    "checkbox",
    "radio",
    "switch",
    "tab",
    "menuitem",
    "option",
    "slider",
    "combobox",
  ];
  const CONTROLS = [
    "a[href]",
    "button",
    "input",
    "select",
    "textarea",
    "summary",
    ...ROLES.map((r) => `[role=${r}]`),
  ];
  const start = [scrollX, scrollY] as const;
  const problems = [...document.querySelectorAll<HTMLElement>(CONTROLS.join())].flatMap((control) => {
    if (!control.checkVisibility({ visibilityProperty: true })) return [];
    // The boxes of a task list are never a field to fill in.
    if (control.closest(".markdown") && control.matches("a, :disabled")) return [];
    const target = control.matches("[type=radio], [type=checkbox]")
      ? (control.closest("label") ?? control)
      : control;
    const name = `${control.tagName} "${control.textContent.trim()}"`;
    const { width, height } = target.getBoundingClientRect();
    // Half a hundredth: the browser's own rounding.
    if (width < 43.995 || height < 43.995) return [`${name} ${width.toFixed(1)} x ${height.toFixed(1)}`];
    target.scrollIntoView({ block: "center", behavior: "instant" });
    const box = target.getBoundingClientRect();
    const middle = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return target.contains(middle) ? [] : [`${name} is covered`];
  });
  scrollTo({ left: start[0], top: start[1], behavior: "instant" });
  return problems;
}
