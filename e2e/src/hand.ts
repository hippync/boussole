// The three ways to do the path: a finger, a mouse, or the keyboard alone.
import { expect, type Locator, type Page } from "@playwright/test";

export interface Hand {
  kind: "pointer" | "keyboard";
  /** A button or a link, once it can be used. Once: a press the site ignores fails the test. */
  press(target: Locator): Promise<void>;
  /** An option of the quiz. */
  choose(option: Locator): Promise<void>;
  write(field: Locator, text: string): Promise<void>;
}

/** The site ignores a press for 1 s in some places, on purpose: a double click does nothing there. The control then says so. */
const canBeUsed = (target: Locator) => expect(target).not.toHaveAttribute("aria-disabled", "true");

export function pointer(tap: boolean): Hand {
  const click = (target: Locator) => (tap ? target.tap() : target.click());
  return {
    kind: "pointer",
    press: async (target) => {
      await canBeUsed(target);
      await click(target);
    },
    // The label, as a student does: it is the target, not the small circle.
    choose: async (option) => {
      await canBeUsed(option);
      await click(option.locator("xpath=ancestor::label"));
      await expect(option).toBeChecked();
    },
    write: async (field, text) => {
      await click(field);
      await field.fill(text);
    },
  };
}

/** Never clicks and never moves the focus by code. Each stop of the Tab key must show where the focus is. */
export function keyboard(page: Page): Hand & { reach(target: Locator): Promise<void> } {
  const focused = (target: Locator) => target.evaluate((element) => element === document.activeElement);
  const reach = async (target: Locator, there = () => focused(target)) => {
    await expect(target).toBeVisible();
    // Once round the page, whatever the start.
    for (let stops = 0; !(await there()); stops++) {
      if (stops === 80) throw new Error(`The Tab key never reaches ${target}`);
      await page.keyboard.press("Tab");
      expect(await page.evaluate(focusNotShown), "a stop of the Tab key that shows no focus").toBeNull();
    }
  };
  return {
    /** Without a press: a control at rest too. */
    reach: (target) => reach(target),
    kind: "keyboard",
    press: async (target) => {
      await reach(target);
      await canBeUsed(target);
      await page.keyboard.press("Enter");
    },
    choose: async (option) => {
      const group = option.locator("xpath=ancestor::fieldset");
      await reach(group, () => group.evaluate((g) => g.contains(document.activeElement)));
      // Space chooses the option the Tab key stops on, and the arrows go round the others.
      await page.keyboard.press("Space");
      for (let i = 0; i < 6 && !(await option.isChecked()); i++) await page.keyboard.press("ArrowDown");
      await expect(option).toBeChecked();
    },
    write: async (field, text) => {
      await reach(field);
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.insertText(text);
      await expect(field).toHaveValue(text);
    },
  };
}

/**
 * Runs in the page. The element that has the focus without a student seeing it; null when all is well. Seen: on screen,
 * with an outline of 2 px or more and 3:1 against what is behind it (WCAG 1.4.11). Plain backgrounds only, not images.
 */
export function focusNotShown(): string | null {
  const element = document.activeElement;
  // After the last stop, the focus leaves the page before it comes back to the first.
  if (!element || element === document.body) return null;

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
  // The outline is drawn outside the element: over the first box around it that has a colour.
  let around = element.parentElement;
  while (around && rgba(getComputedStyle(around).backgroundColor).a === 0) around = around.parentElement;
  const behind = around ? rgba(getComputedStyle(around).backgroundColor).rgb : [255, 255, 255];

  const { outlineStyle, outlineWidth, outlineColor, clipPath } = getComputedStyle(element);
  const { rgb, a } = rgba(outlineColor);
  // The opacity of the element, and of each box it is in, fades its outline too.
  let shown = a;
  for (let e: Element | null = element; e; e = e.parentElement) shown *= Number(getComputedStyle(e).opacity);
  const drawn = luminance(rgb.map((v, i) => v * shown + (behind[i] ?? 0) * (1 - shown)));
  const [light = 0, dark = 0] = [drawn, luminance(behind)].sort((x, y) => y - x);
  const box = element.getBoundingClientRect();
  const seen =
    outlineStyle !== "none" &&
    parseFloat(outlineWidth) >= 2 &&
    (light + 0.05) / (dark + 0.05) >= 3 &&
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    clipPath === "none" &&
    Math.min(box.width, box.height) > 1 &&
    box.bottom > 0 &&
    box.top < innerHeight &&
    box.right > 0 &&
    box.left < innerWidth;
  return seen ? null : element.outerHTML.slice(0, 200);
}
