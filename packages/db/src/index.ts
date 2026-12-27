import { fileURLToPath } from "node:url";
import postgres from "postgres";

export type Sql = postgres.Sql;
export type TransactionSql = postgres.TransactionSql;

/** Opens a client for one database role. Which URL you pass decides what the code can read. */
export function connect(url: string): Sql {
  return postgres(url, { onnotice: () => {} });
}

/** Loads `.env` from the repo root when it exists (local dev); CI sets the environment directly. */
export function loadEnv(): void {
  try {
    process.loadEnvFile(fileURLToPath(new URL("../../../.env", import.meta.url)));
  } catch {
    // No .env file.
  }
}

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}. Copy .env.example to .env (and run \`pnpm db:up\`).`);
  return value;
}

export { migrate } from "./migrate.ts";
