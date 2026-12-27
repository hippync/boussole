// The leak check itself: pages that leak in every place, from a small server of this test, must be found out. Without
// it, a check that reads nothing would pass for ever.
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, test } from "@playwright/test";
import { type Watch, watch } from "./src/watch.ts";

const SECRET = "zqplanted";

/** Opens a page that runs `script`, where `s` is the secret: in two pieces, so that only its use can be a leak. */
async function open(page: Page, script: string): Promise<Watch> {
  const html = `<!doctype html><title>x</title><input><script>const s = "zqplan" + "ted"; ${script}</script>`;
  const server = createServer((req, res) => {
    if (req.url === "/text") return res.end(SECRET);
    if (req.url === "/api/quizzes/a.b") return res.end(JSON.stringify({ questions: [{ correct: 1 }] }));
    return res.setHeader("content-type", "text/html").end(html);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const seen = await watch(page.context(), page, origin, new Map([["the secret", SECRET]]));
  await page.goto(origin, { waitUntil: "networkidle" });
  server.close();
  return seen;
}

const LEAKS = {
  "page source shows the secret": `document.body.insertAdjacentHTML("beforeend", "<p hidden title=" + s + "></p>")`,
  "fields shows the secret": `document.querySelector("input").value = s`,
  "localStorage shows the secret": `localStorage.setItem("x", s)`,
  "sessionStorage shows the secret": `sessionStorage.setItem("x", s)`,
  "history state shows the secret": `history.replaceState(s, "")`,
  "cookies shows the secret": `document.cookie = "x=" + s`,
  "address shows the secret": `location.hash = s`,
  "console shows the secret": `console.log(s)`,
  "GET /text (body) shows the secret": `fetch("/text")`,
  "GET /quizzes/a.b has an unknown field: questions[].correct": `fetch("/api/quizzes/a.b")`,
  "A request left this machine: https://exemple.invalid": `fetch("https://exemple.invalid").catch(() => {})`,
};

for (const [problem, script] of Object.entries(LEAKS))
  test(`finds: ${problem}`, async ({ page }) => {
    const seen = await open(page, script);
    await expect(seen.look()).rejects.toThrow();
    expect(seen.problems).toContain(problem);
  });

test("finds nothing on a page that does not leak", async ({ page }) => {
  await (await open(page, "")).look();
});
