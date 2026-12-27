// pnpm e2e [Playwright options]: the student path in a real browser, on the built site and the API of `pnpm dev:fake`.
// It makes its own database and two servers on free ports, and removes all of it at the end, also after a failure.
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, env, loadEnv, migrate } from "@boussole/db";
import { startFakeApi } from "../apps/api/scripts/fake-api.ts";
import { fakeEmbedder } from "../packages/harness/src/loop/embedder.ts";
import { loadPack } from "../scripts/pack/load.ts";
import { writeCourse } from "./src/course.ts";
import { createDatabase, e2eDbName, refuseRemote, withDatabase } from "./src/database.ts";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const WEB = fileURLToPath(new URL("../apps/web/", import.meta.url));
const VITE = join(WEB, "node_modules/vite/bin/vite.js");
const PLAYWRIGHT = join(HERE, "node_modules/@playwright/test/cli.js");

/** What to undo, last first. */
const cleanups: (() => unknown)[] = [];
let child: ChildProcess | null = null;
let stopped = false;
// The clean-up below still runs after Ctrl+C.
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    stopped = true;
    child?.kill();
  });

function node(
  script: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
): ChildProcess {
  if (stopped) throw new Error("Stopped.");
  return spawn(process.execPath, [script, ...args], { stdio: "inherit", env: process.env, ...options });
}

async function run(...args: Parameters<typeof node>): Promise<number> {
  child = node(...args);
  const [code] = (await once(child, "exit")) as [number | null];
  child = null;
  return code ?? 1;
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

async function answers(url: string, server: ChildProcess): Promise<void> {
  for (const end = Date.now() + 20_000; Date.now() < end;) {
    if (server.exitCode !== null) break;
    if (
      await fetch(url).then(
        (res) => res.ok,
        () => false,
      )
    )
      return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The built site did not start.");
}

async function main(): Promise<number> {
  loadEnv();
  const urls = [env("DATABASE_URL"), env("APP_DATABASE_URL"), env("HARNESS_DATABASE_URL")];
  urls.forEach(refuseRemote);
  const name = e2eDbName(HERE);
  const [ownerUrl = "", appUrl, harnessUrl] = urls.map((url) => withDatabase(url, name));

  const admin = connect(env("DATABASE_URL"));
  cleanups.push(() => admin.end());
  const database = await createDatabase(admin, name);
  cleanups.push(database.drop);

  // What a killed run of this worktree left: the lock of createDatabase says that none is running.
  const folders = `${name}-`;
  for (const left of readdirSync(tmpdir()).filter((entry) => entry.startsWith(folders)))
    rmSync(join(tmpdir(), left), { recursive: true, force: true });
  const folder = mkdtempSync(join(tmpdir(), folders));
  cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
  const pack = join(folder, "pack");
  const site = join(folder, "site");

  const owner = connect(ownerUrl);
  try {
    await migrate(owner);
    writeCourse(pack);
    await loadPack(owner, pack, fakeEmbedder);
  } finally {
    await owner.end();
  }

  if (
    (await run(VITE, ["build", "--outDir", site, "--emptyOutDir", "--logLevel", "error"], { cwd: WEB })) !== 0
  )
    return 1;

  const api = await startFakeApi({
    NODE_ENV: process.env.NODE_ENV,
    APP_DATABASE_URL: appUrl,
    HARNESS_DATABASE_URL: harnessUrl,
    PORT: "0",
  });
  cleanups.push(api.stop);
  const { port: apiPort } = api.server.address() as AddressInfo;

  const port = await freePort();
  const preview = node(
    VITE,
    ["preview", "--outDir", site, "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
    // vite.config.ts reads PORT to find the API.
    { cwd: WEB, env: { ...process.env, PORT: String(apiPort) } },
  );
  cleanups.push(async () => {
    if (preview.exitCode === null && preview.kill()) await once(preview, "exit");
  });
  const address = `http://127.0.0.1:${port}`;
  await answers(address, preview);

  return run(PLAYWRIGHT, ["test", ...process.argv.slice(2)], {
    cwd: HERE,
    env: { ...process.env, E2E_ADDRESS: address, E2E_DATABASE_URL: ownerUrl },
  });
}

try {
  process.exitCode = await main();
} finally {
  for (const undo of cleanups.reverse())
    try {
      await undo();
    } catch (e) {
      process.exitCode = 1;
      console.error(`Clean-up failed: ${e instanceof Error ? e.message : String(e)}`);
    }
}
