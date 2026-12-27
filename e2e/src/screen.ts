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

  expect.soft(await page.evaluate(smallTargets), `targets under 44 px, ${name}`).toEqual([]);
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect.soft(sideways, `sideways scroll, ${name}`).toBe(0);
}

/** Runs in the page. A radio button or a check box counts with its label. A link inside a course text is exempt. */
function smallTargets(): string[] {
  const CONTROLS = "a[href], button, input, select, textarea, summary, [role=button], [role=link]";
  return [...document.querySelectorAll<HTMLElement>(CONTROLS)].flatMap((control) => {
    if (!control.checkVisibility({ visibilityProperty: true }) || control.closest(".markdown")) return [];
    const target = control.matches("[type=radio], [type=checkbox]")
      ? (control.closest("label") ?? control)
      : control;
    const { width, height } = target.getBoundingClientRect();
    // Half a hundredth: the browser's own rounding.
    if (width >= 43.995 && height >= 43.995) return [];
    return [`${control.tagName} "${control.textContent.trim()}" ${width.toFixed(1)} x ${height.toFixed(1)}`];
  });
}
