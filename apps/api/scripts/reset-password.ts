// Makes a link to choose a new password, for an account that exists, and prints it once. Usage:
//   pnpm reset-password --email lea@example.com
import { parseArgs } from "node:util";
import { connect, env, loadEnv } from "@boussole/db";
import { hashToken, newToken } from "../src/auth/crypto.ts";

const { values } = parseArgs({ options: { email: { type: "string" } } });
if (!values.email) {
  console.error("Usage: pnpm reset-password --email <email>");
  process.exit(1);
}

loadEnv();
const sql = connect(env("DATABASE_URL"));
const token = newToken();
const made = await sql`
  INSERT INTO password_resets (user_id, token_hash, expires_at)
  SELECT id, ${hashToken(token)}, now() + interval '24 hours'
  FROM users WHERE email = ${values.email.trim().toLowerCase()}
  ON CONFLICT (user_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at`;
await sql.end();
if (made.count === 0) {
  console.error(
    "No account for this email. If the invitation was never accepted, send its link again or make a new one with pnpm invite.",
  );
  process.exit(1);
}
console.log(
  "Password reset link (shown once, works once, for 24 hours). Earlier links for this account no longer work.",
);
console.log(`http://localhost:5173/#reinitialisation=${token}`);
