// pnpm exec tsx scripts/worktree-db.ts <setup|archive>
// Sets up or tears down an isolated Postgres database for a git worktree.
// Must NOT run in the primary checkout.

import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "@boussole/db";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ENV_FILE = join(ROOT, ".env");

// --- Pure functions (exported for unit tests) ---

/** Generates a unique, safe Postgres database name for a worktree path. */
export function generateDbName(wtAbsPath: string): string {
  const safe =
    basename(wtAbsPath)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "wt";
  const hash = createHash("sha1").update(wtAbsPath).digest("hex").slice(0, 4);
  const prefix = "boussole_wt_";
  // 63 - len(prefix) - len("_") - len(hash) = 46 max for the safe segment
  return `${prefix}${safe.slice(0, 46)}_${hash}`;
}

/** Rewrites the database name in all three *_DATABASE_URL entries in an .env file. */
export function rewriteUrls(envContent: string, dbName: string): string {
  return envContent.replace(/(postgres:\/\/[^@]+@[^/\n]+\/)([^\s]+)/g, `$1${dbName}`);
}

/** Returns true when the given directory is a git worktree (.git is a file, not a directory). */
export function isWorktreeGitPath(cwd: string): boolean {
  const stat = statSync(join(cwd, ".git"), { throwIfNoEntry: false });
  return !!stat && !stat.isDirectory();
}

/** Returns true when the name is safe to use in a DROP/CREATE DATABASE statement. */
export function isValidWorktreeDbName(name: string): boolean {
  return /^boussole_wt_[a-z0-9_]+$/.test(name);
}

// --- Internal helpers ---

function requireWorktree(): void {
  if (!isWorktreeGitPath(ROOT)) {
    console.error("Error: This script must run in a git worktree, not the primary checkout.");
    console.error("Create a worktree with: git worktree add <path> <branch>");
    process.exit(1);
  }
}

function readEnvFile(): string {
  try {
    return readFileSync(ENV_FILE, "utf8");
  } catch {
    console.error(`Error: .env not found. Copy .env.example to .env first.`);
    process.exit(1);
  }
}

function extractDbName(envContent: string): string {
  const m = /^DATABASE_URL=postgres:\/\/[^@]+@[^/\n]+\/([^\s]+)/m.exec(envContent);
  if (!m?.[1]) {
    console.error("Error: DATABASE_URL not found in .env");
    process.exit(1);
  }
  return m[1];
}

/** Returns the owner-role URL pointed at the base `boussole` database (for CREATE/DROP). */
function adminUrl(envContent: string): string {
  const m = /^DATABASE_URL=(postgres:\/\/[^@]+@[^/\n]+\/)[^\s]+/m.exec(envContent);
  if (!m?.[1]) {
    console.error("Error: DATABASE_URL not found in .env");
    process.exit(1);
  }
  return `${m[1]}boussole`;
}

async function requirePostgres(url: string) {
  const sql = connect(url);
  try {
    await sql`SELECT 1`;
  } catch {
    await sql.end();
    console.error("Error: Cannot connect to Postgres.");
    console.error("Start it with: pnpm db:up  (run from the primary checkout)");
    process.exit(1);
  }
  return sql;
}

// --- Commands ---

async function setup(): Promise<void> {
  requireWorktree();

  const dbName = generateDbName(ROOT);
  const envContent = readEnvFile();
  const url = adminUrl(envContent);
  const sql = await requirePostgres(url);

  try {
    const rows = await sql`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
    if (rows.length === 0) {
      console.log(`Creating database ${dbName} ...`);
      // CREATE DATABASE cannot run inside a transaction and cannot use bind params for identifiers.
      // dbName is validated: only [a-z0-9_] from generateDbName.
      await sql.unsafe(`CREATE DATABASE "${dbName}"`);
    } else {
      console.log(`Database ${dbName} already exists, skipping creation.`);
    }
  } finally {
    await sql.end();
  }

  const newEnv = rewriteUrls(envContent, dbName);
  if (newEnv !== envContent) {
    writeFileSync(ENV_FILE, newEnv);
    console.log(`Updated .env to use database ${dbName}`);
  }

  console.log("Running migrations ...");
  execSync("pnpm db:migrate", { stdio: "inherit", cwd: ROOT });

  console.log("Loading course pack ...");
  execSync("pnpm pack:load agents-ia", { stdio: "inherit", cwd: ROOT });

  console.log(`\nSetup complete. Worktree database: ${dbName}`);
}

async function archive(): Promise<void> {
  requireWorktree();

  const envContent = readEnvFile();
  const dbName = extractDbName(envContent);

  if (!isValidWorktreeDbName(dbName)) {
    console.error(`Error: "${dbName}" does not match boussole_wt_[a-z0-9_]+.`);
    console.error("Refusing to drop a non-worktree database.");
    process.exit(1);
  }

  const url = adminUrl(envContent);
  const sql = await requirePostgres(url);

  try {
    // Terminate open connections before dropping.
    // dbName passes isValidWorktreeDbName so it is [a-z0-9_] only — safe to interpolate.
    await sql.unsafe(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity ` +
        `WHERE datname = '${dbName}' AND pid <> pg_backend_pid()`,
    );
    await sql.unsafe(`DROP DATABASE IF EXISTS "${dbName}"`);
    console.log(`Dropped database ${dbName}`);
  } finally {
    await sql.end();
  }
}

// --- CLI entry point (not executed when imported as a module) ---

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === "setup") {
    setup().catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
  } else if (command === "archive") {
    archive().catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
  } else {
    console.error("Usage: pnpm exec tsx scripts/worktree-db.ts <setup|archive>");
    process.exit(1);
  }
}
