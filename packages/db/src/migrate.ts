// Applies db/migrations/*.sql in order with the owner role, then sets the role passwords from the environment.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { env, type Sql } from "./index.ts";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../../db/migrations/", import.meta.url));

export async function migrate(sql: Sql): Promise<string[]> {
  await sql`CREATE SCHEMA IF NOT EXISTS migrations`;
  await sql`CREATE TABLE IF NOT EXISTS migrations.applied (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const done = new Set(
    (await sql<{ name: string }[]>`SELECT name FROM migrations.applied`).map((r) => r.name),
  );
  const applied: string[] = [];
  for (const name of readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    if (done.has(name)) continue;
    const body = readFileSync(MIGRATIONS_DIR + name, "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`INSERT INTO migrations.applied (name) VALUES (${name})`;
    });
    applied.push(name);
  }
  await setPassword(sql, "boussole_app", env("APP_DB_PASSWORD"));
  await setPassword(sql, "boussole_harness", env("HARNESS_DB_PASSWORD"));
  return applied;
}

async function setPassword(sql: Sql, role: string, password: string): Promise<void> {
  // ALTER ROLE takes no bind parameters; quote the literal.
  await sql.unsafe(`ALTER ROLE ${role} PASSWORD '${password.replaceAll("'", "''")}'`);
}
