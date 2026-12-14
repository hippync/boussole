import { connect, env, loadEnv, migrate } from "@boussole/db";

/** Brings the test database up to date once, before any test file runs. */
export default async function setup(): Promise<void> {
  loadEnv();
  const sql = connect(env("DATABASE_URL"));
  try {
    await migrate(sql);
  } finally {
    await sql.end();
  }
}
