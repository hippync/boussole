import type { Sql } from "@boussole/db";
import { Hono } from "hono";
import { authRoutes } from "./auth/routes.ts";
import { type AppEnv, requireSession } from "./auth/session.ts";

/** `sql` must be a client for the `boussole_app` role: it cannot read the solutions schema. */
export function createApp(sql: Sql) {
  const app = new Hono<AppEnv>();
  app.route("/auth", authRoutes(sql));
  app.use("/me", requireSession(sql));
  app.get("/me", (c) => {
    const { userId, courseId, role } = c.get("session");
    return c.json({ user_id: userId, course_id: courseId, role });
  });
  return app;
}
