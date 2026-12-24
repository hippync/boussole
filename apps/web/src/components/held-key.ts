import type { KeyboardEvent } from "react";

/** For a button that sends: a browser clicks again and again while Enter is held down. */
export function ignoreHeldKey(e: KeyboardEvent): void {
  if (e.key === "Enter" && e.repeat) e.preventDefault();
}
