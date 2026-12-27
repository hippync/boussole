// What the browser cannot do for the path: invite a student, make a reset link, save a quiz, move the clock of the hint delay, read what was saved.
// The only file of the tests that knows the address of the database.
import { randomUUID } from "node:crypto";
import { connect, env } from "@boussole/db";
import { invite, resetLink } from "../../apps/api/test/helpers.ts";
import { COURSE } from "./course.ts";

export interface Student {
  /** For the link of the invitation. */
  token: string;
  /** The token of a new reset link, once the account exists. */
  resetLink(): Promise<string>;
  /** Saves a mastered quiz on a notion. */
  master(notion: string): Promise<void>;
  /** Makes the last hint 60 s older: the gate's own rule then decides, and nobody waits. */
  letTimePass(exercise: string): Promise<void>;
  /** The saved hint state of an exercise. */
  state(exercise: string): Promise<{ hint_level: number; checks_used: number; attempts: number } | undefined>;
  end(): Promise<void>;
}

export async function newStudent(): Promise<Student> {
  const owner = connect(env("E2E_DATABASE_URL"));
  const email = `${randomUUID()}@test.invalid`;
  const user = owner`(SELECT id FROM users WHERE email = ${email})`;
  return {
    token: await invite(owner, { email, course: COURSE.id }),
    resetLink: () => resetLink(owner, email),
    master: async (notion) => {
      await owner`INSERT INTO quiz_submissions (user_id, course_id, notion_id, answers, score, total)
                  VALUES (${user}, ${COURSE.id}, ${notion}, '[]', 3, 3)`;
    },
    letTimePass: async (exercise) => {
      const moved = await owner`
        UPDATE hint_state SET last_hint_at = last_hint_at - interval '60 seconds'
        WHERE user_id = ${user} AND exercise_id = ${exercise} AND last_hint_at IS NOT NULL`;
      if (moved.count !== 1) throw new Error("No hint was unlocked yet");
    },
    state: async (exercise) => {
      const [row] = await owner<{ hint_level: number; checks_used: number; attempts: number }[]>`
        SELECT hint_level, checks_used, attempts FROM hint_state
        WHERE user_id = ${user} AND exercise_id = ${exercise}`;
      return row && { ...row };
    },
    end: () => owner.end(),
  };
}
