// Vite itself: the dev server serves the app at every page address, and a bundle stays free of server code.
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { build, createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));

// Echoes what reaches the API behind the proxy.
const api = createHttpServer((req, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ url: req.url, host: req.headers.host, cookie: req.headers.cookie }));
});
let vite: ViteDevServer;
let origin: string;
const previousPort = process.env.PORT;
beforeAll(async () => {
  await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
  process.env.PORT = String((api.address() as AddressInfo).port);
  vite = await createServer({
    root,
    logLevel: "silent",
    server: { port: 0, host: "127.0.0.1", ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await vite.listen();
  origin = `http://127.0.0.1:${(vite.httpServer?.address() as AddressInfo).port}`;
});
afterAll(async () => {
  if (previousPort === undefined) delete process.env.PORT;
  else process.env.PORT = previousPort;
  await vite.close();
  api.close();
});

it.each(["/", "/notions/agents.tool_calling", "/notions/agents.tool_calling/quiz", "/exercices/E1"])(
  "serves the app at %s",
  async (path) => {
    const res = await fetch(origin + path, { headers: { accept: "text/html" } });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('id="root"');
  },
);

it("forwards /api without the prefix, and keeps the host for the CSRF check", async () => {
  const res = await fetch(`${origin}/api/me?x=1`, { headers: { cookie: "a=b" } });
  expect(await res.json()).toEqual({ url: "/me?x=1", host: new URL(origin).host, cookie: "a=b" });
});

it("bundles the course-pack schemas without pack content or Node built-ins", async () => {
  const entry = "virtual:entry.ts";
  const schemas = fileURLToPath(new URL("../../../packages/course-pack/src/index.ts", import.meta.url));
  const result = await build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins: [
      {
        name: "entry",
        resolveId: (id) => (id === entry ? entry : null),
        load: (id) =>
          id === entry ? `import * as s from ${JSON.stringify(schemas)}; globalThis.s = s;` : null,
      },
    ],
    build: { write: false, rollupOptions: { input: entry } },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ("output" in r ? r.output : []));
  const chunks = outputs.flatMap((o) => (o.type === "chunk" ? [o] : []));
  const modules = chunks.flatMap((c) => Object.keys(c.modules));
  expect(modules.some((m) => m.includes("packages/course-pack/src"))).toBe(true);
  expect(modules.filter((m) => /\/course-packs\/|browser-external|^node:/.test(m))).toEqual([]);
  expect(chunks.flatMap((c) => c.imports)).toEqual([]);
});

it("builds CSS that Safari 15 reads", async () => {
  const result = await build({ root, logLevel: "silent", build: { write: false } });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ("output" in r ? r.output : []));
  const css = outputs
    .flatMap((o) => (o.fileName.endsWith(".css") && "source" in o ? [String(o.source)] : []))
    .join("");
  // Safari reads "(width<=480px)" only from 16.4.
  expect(css).toContain("@media (max-width:480px)");
  expect(css).not.toMatch(/@media[^{]*[<>]/);
  // The component tests see the classes, not their colours.
  expect(css).toContain(".gauge .fixed{background:var(--muted)}");
  expect(css).toContain(".gauge .removable{background:var(--accent)}");
  // A link at rest is as pale as a button.
  expect(css).toMatch(/:is\(a,button\)\[aria-disabled=true\]\{[^}]*opacity:\.6/);
});
