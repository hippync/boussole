import { connect, env, loadEnv, migrate } from "./index.ts";

loadEnv();
const sql = connect(env("DATABASE_URL"));
const applied = await migrate(sql);
console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
await sql.end();
