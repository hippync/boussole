import { randomUUID } from "node:crypto";
import type { Sql } from "@boussole/db";

/** A throwaway course, so test files can share the dev database without seeing each other's rows. */
export async function createCourse(owner: Sql): Promise<string> {
  const id = `test-${randomUUID()}`;
  await owner`INSERT INTO courses (id, title) VALUES (${id}, 'Cours de test')`;
  return id;
}

export async function dropCourse(owner: Sql, id: string): Promise<void> {
  await owner`DELETE FROM invitations WHERE course_id = ${id}`;
  await owner`DELETE FROM users WHERE id IN (SELECT user_id FROM enrollments WHERE course_id = ${id})`;
  // Exercises and hint state cascade from the notion.
  await owner`DELETE FROM notions WHERE course_id = ${id}`;
  await owner`DELETE FROM courses WHERE id = ${id}`;
}

export function testEmail(): string {
  return `${randomUUID()}@test.invalid`;
}

/** An enrolled student of the course; returns the user ID. */
export async function createStudent(owner: Sql, course: string): Promise<string> {
  const [user] = await owner<{ id: string }[]>`
    INSERT INTO users (email, password_hash) VALUES (${testEmail()}, 'x') RETURNING id`;
  if (!user) throw new Error("User was not created");
  await owner`INSERT INTO enrollments (user_id, course_id, role) VALUES (${user.id}, ${course}, 'student')`;
  return user.id;
}

/** An exercise of the course, with a notion of its own. */
export async function createExercise(owner: Sql, course: string, id: string): Promise<void> {
  const notion = `notion-${id}`;
  await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions)
              VALUES (${course}, ${notion}, 'Notion de test', 'prof', '{}', '{}')`;
  await owner`INSERT INTO exercises (course_id, id, notion_id, check_type, misconceptions, max_checks, source)
              VALUES (${course}, ${id}, ${notion}, 'exact', '{}', 3, 'prof')`;
}
