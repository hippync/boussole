// What the dev server serves from the disk (/@fs/). The answers are an invented pack in a temporary folder: no test
// asks for a real one.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const repo = fileURLToPath(new URL("../../..", import.meta.url));
const SECRET = "reponse-inventee";

const temp = realpathSync.native(mkdtempSync(join(tmpdir(), "boussole-fs-")));
const pack = join(temp, "course-packs", "demo");
mkdirSync(join(pack, "solutions"), { recursive: true });
writeFileSync(join(pack, "chunks.json"), '["passage-invente"]');
writeFileSync(join(pack, "solutions", "answers.json"), JSON.stringify([SECRET]));

let vite: ViteDevServer;
let origin: string;
beforeAll(async () => {
  vite = await createServer({
    root,
    logLevel: "silent",
    // The invented pack is allowed on purpose: only the rule on solutions can then refuse its answers.
    server: { port: 0, host: "127.0.0.1", ws: false, fs: { allow: [temp] } },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await vite.listen();
  origin = `http://127.0.0.1:${(vite.httpServer?.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await vite.close();
  rmSync(temp, { recursive: true, force: true });
});

const get = (path: string) => fetch(`${origin}/@fs/${path.replaceAll("\\", "/").replace(/^\//, "")}`);

it("refuses the answers of a pack, even in an allowed folder", async () => {
  expect(await (await get(join(pack, "chunks.json"))).text()).toContain("passage-invente");
  for (const query of ["", "?raw", "?url", "?import&raw", "?inline", "?raw??"]) {
    const res = await get(join(pack, "solutions", "answers.json") + query);
    expect([query, res.status]).toEqual([query, 403]);
    expect(await res.text()).not.toContain(SECRET);
  }
});

it.each([
  "CLAUDE.md",
  "package.json",
  "course-packs/agents-ia/notion-map.json",
  "packages/harness/package.json",
])("refuses %s", async (path) => {
  expect((await get(join(repo, path))).status).toBe(403);
});

it.each(["packages/course-pack/src/index.ts", "apps/web/src/main.tsx"])("serves %s", async (path) => {
  expect((await get(join(repo, path))).status).toBe(200);
});

it.each(["node_modules", "node_modules/.pnpm/node_modules"])(
  "refuses the server packages linked in %s, and serves the two shared ones",
  async (modules) => {
    const statuses: Record<string, number> = {};
    for (const name of ["api", "db", "evals", "harness", "course-pack", "api-types"]) {
      const folder = join(temp, modules, "@boussole", name, "src");
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "invente.json"), "{}");
      statuses[name] = (await get(join(folder, "invente.json"))).status;
    }
    expect(statuses).toEqual({
      api: 403,
      db: 403,
      evals: 403,
      harness: 403,
      "course-pack": 200,
      "api-types": 200,
    });
  },
);

it("keeps Vite's own refusals", () => {
  expect(vite.config.server.fs.deny).toEqual(expect.arrayContaining([".env", ".env.*", "**/.git/**"]));
});
