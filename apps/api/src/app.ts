import type { Sql } from "@boussole/db";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { authRoutes } from "./auth/routes.ts";
import type { Tutor } from "../../../packages/harness/src/turn/index.ts";
import { type AppEnv, requireSession } from "./auth/session.ts";
import { courseRoutes } from "./routes/course.ts";
import { tutoringRoutes } from "./routes/tutoring.ts";

/**
 * `sql` must be a client for the `boussole_app` role: it cannot read the solutions schema. Routes never hold the
 * harness client; they only see `tutor`.
 */
export function createApp(sql: Sql, tutor: Tutor) {
  const app = new Hono<AppEnv>();
  // Blocks cross-site form posts; cross-site JSON is already stopped by CORS, which the API does not open.
  app.use(csrf());
  app.route("/auth", authRoutes(sql));
  app.use("/me", requireSession(sql));
  app.get("/me", (c) => {
    const { userId, courseId, role } = c.get("session");
    return c.json({ user_id: userId, course_id: courseId, role });
  });
  app.use("/course", requireSession(sql));
  app.use("/notions/*", requireSession(sql));
  app.use("/exercises/*", requireSession(sql));
  app.use("/messages", requireSession(sql));
  app.route("/", courseRoutes(sql, tutor));
  app.route("/", tutoringRoutes(tutor));
  return app;
}
