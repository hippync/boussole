// Creates an invitation and prints its one-time token. Usage:
//   pnpm invite --email lea@example.com --course agents-ia-pilote [--role student|prof] [--days 14]
import { parseArgs } from "node:util";
import { connect, env, loadEnv } from "@boussole/db";
import { hashToken, newToken } from "../src/auth/crypto.ts";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    course: { type: "string" },
    role: { type: "string", default: "student" },
    days: { type: "string", default: "14" },
  },
});
if (!values.email || !values.course || !["student", "prof"].includes(values.role)) {
  console.error("Usage: pnpm invite --email <email> --course <course_id> [--role student|prof] [--days 14]");
  process.exit(1);
}

loadEnv();
const sql = connect(env("DATABASE_URL"));
const [course] = await sql`SELECT 1 FROM courses WHERE id = ${values.course}`;
if (!course) {
  console.error(`No course "${values.course}". Load its course pack first.`);
  await sql.end();
  process.exit(1);
}
const token = newToken();
await sql`
  INSERT INTO invitations (token_hash, email, course_id, role, expires_at)
  VALUES (${hashToken(token)}, ${values.email.trim().toLowerCase()}, ${values.course}, ${values.role},
          now() + make_interval(days => ${Number(values.days)}))`;
await sql.end();
console.log(`Invitation token (shown once): ${token}`);
console.log(`Link for the local app: http://localhost:5173/#invitation=${token}`);
