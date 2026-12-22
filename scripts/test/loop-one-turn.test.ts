// The default course of `pnpm loop:turn` (#74). The script itself calls Bedrock, so only this part is tested.
import { connect, env } from "@boussole/db";
import { afterAll, expect, it } from "vitest";
import { pilotCourseId } from "../pack/pilot-course.ts";

const app = connect(env("APP_DATABASE_URL"));
afterAll(() => app.end());

it("is the course the pilot pack loads (pnpm pack:load agents-ia)", async () => {
  expect(await app`SELECT 1 FROM notions WHERE course_id = ${pilotCourseId()} LIMIT 1`).toHaveLength(1);
});
