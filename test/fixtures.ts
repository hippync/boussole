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
  await owner`DELETE FROM courses WHERE id = ${id}`;
}

export function testEmail(): string {
  return `${randomUUID()}@test.invalid`;
}
