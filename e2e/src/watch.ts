// Reads all that the browser gets and keeps, and looks for what is still locked (leaks.ts).
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { leaksIn, type Locked, problemsOf } from "./leaks.ts";

export interface Watch {
  /** From now on, the student may see these. Said before the action that shows them. */
  unlock(...names: string[]): void;
  /** Reads the page as it is, then fails if anything went wrong since the start. */
  look(): Promise<void>;
  problems: string[];
}

/** Before the first page is opened. `origin`: the only address the browser may reach. */
export async function watch(
  context: BrowserContext,
  page: Page,
  origin: string,
  secrets: Locked,
): Promise<Watch> {
  const locked = new Map(secrets);
  const problems: string[] = [];

  // The response is read before the page gets it: none is missed because the page moved on.
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== origin) {
      problems.push(`A request left this machine: ${new URL(request.url()).origin}`);
      return route.abort();
    }
    // What is locked when the page asks, not when the answer comes.
    const lockedThen = new Map(locked);
    const response = await route.fetch({ maxRedirects: 0 });
    const body = await response.body();
    const answer = { method: request.method(), url: request.url(), headers: response.headers(), body };
    problems.push(...problemsOf(answer, lockedThen));
    await route.fulfill({ response, body });
  });
  page.on("websocket", () => problems.push("The page opened a WebSocket, which nothing reads"));
  page.on("pageerror", (error) => problems.push(`Error in the page: ${error.message}`));
  page.on("console", (message) => {
    problems.push(...leaksIn("console", message.text(), locked));
    // The first check of the session, before there is one.
    const noSession = message.location().url.endsWith("/api/me") && message.text().includes("401");
    if (message.type() === "error" && !noSession) problems.push(`Console error: ${message.text()}`);
  });

  return {
    problems,
    unlock: (...names) => {
      for (const name of names) if (!locked.delete(name)) throw new Error(`"${name}" is not locked`);
    },
    look: async () => {
      const cookies = JSON.stringify(await context.cookies());
      const kept = { ...(await page.evaluate(readPage)), cookies, address: page.url() };
      for (const [place, text] of Object.entries(kept)) problems.push(...leaksIn(place, text, locked));
      expect(problems).toEqual([]);
    },
  };
}

/** Runs in the page. */
async function readPage() {
  const fields = [...document.querySelectorAll<HTMLInputElement>("input, textarea, select")];
  const databases = await indexedDB.databases();
  const caches = await window.caches.keys();
  // The site uses neither: one that appears must be read here before it is allowed.
  if (databases.length + caches.length > 0) throw new Error("The page keeps data this test does not read");
  return {
    "page source": document.documentElement.outerHTML,
    "page text": document.documentElement.textContent,
    fields: fields.map((f) => f.value).join("\n"),
    localStorage: JSON.stringify(Object.entries(localStorage)),
    sessionStorage: JSON.stringify(Object.entries(sessionStorage)),
    "history state": JSON.stringify(history.state) ?? "",
  };
}
