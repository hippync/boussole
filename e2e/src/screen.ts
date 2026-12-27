// What every screen must respect: axe, targets of 44 px, no sideways scroll. All findings of a run are reported, so a
// failure here does not stop the path.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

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
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect.soft(sideways, `sideways scroll, ${name}`).toBe(0);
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
