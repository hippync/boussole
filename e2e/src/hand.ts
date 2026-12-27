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

/**
 * Where the site ignores a press for 1 s on purpose, so that a double click does nothing there, and shows no sign of it.
 * Anywhere else, a button at rest says so with `aria-disabled`, and a press that is ignored is a bug.
 */
const RESTING = {
  /** The sign-in form or the invitation, when it has just replaced the other (#102). */
  "a form that replaced another": ["pointer"],
  /** #98 */
  "the options of a quiz that has just opened": ["pointer"],
  /** #98. The keyboard too: a held Enter must not leave the correction. */
  "the links after a correction": ["pointer", "keyboard"],
} satisfies Record<string, Hand["kind"][]>;

/** The only action the tests repeat: presses until `done` passes, for 3 s at most, in the places above. */
export async function pressAgain(
  hand: Hand,
  place: keyof typeof RESTING,
  target: Locator,
  done: () => Promise<void>,
): Promise<void> {
  const kinds: Hand["kind"][] = RESTING[place];
  if (!kinds.includes(hand.kind)) {
    await hand.press(target);
    return done();
  }
  await expect(target).toBeVisible();
  await expect(async () => {
    // Gone when the last press worked just after `done` gave up.
    if (await target.isVisible()) await hand.press(target);
    await done();
  }).toPass({ timeout: 3000, intervals: [100] });
}

const canBeUsed = (target: Locator) => expect(target).not.toHaveAttribute("aria-disabled", "true");

export function pointer(tap: boolean): Hand {
  const click = (target: Locator) => (tap ? target.tap() : target.click());
  const hand: Hand = {
    kind: "pointer",
    press: async (target) => {
      await canBeUsed(target);
      await click(target);
    },
    // The label, as a student does: it is the target, not the small circle.
    choose: (option) =>
      pressAgain(
        hand,
        "the options of a quiz that has just opened",
        option.locator("xpath=ancestor::label"),
        () => expect(option).toBeChecked({ timeout: 100 }),
      ),
    write: async (field, text) => {
      await click(field);
      await field.fill(text);
    },
  };
  return hand;
}

/** Never clicks and never moves the focus by code. Each stop of the Tab key must show where the focus is. */
export function keyboard(page: Page): Hand {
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
  const drawn = luminance(rgb.map((v, i) => v * a + (behind[i] ?? 0) * (1 - a)));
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
