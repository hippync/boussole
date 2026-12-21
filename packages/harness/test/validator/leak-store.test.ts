import { connect, env } from "@boussole/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCourse, dropCourse } from "../../../../test/fixtures.ts";
import { leakIn, loadProbes } from "../../src/validator/leak.ts";

const owner = connect(env("DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
let course: string;

// A made-up exercise, never one from the pilot pack.
beforeAll(async () => {
  course = await createCourse(owner);
  await owner`INSERT INTO notions (course_id, id, title, source, prerequisites, misconceptions)
              VALUES (${course}, 'n.budget', 'Budget', 'perso', '{}', '{}')`;
  await owner`INSERT INTO exercises (course_id, id, notion_id, check_type, misconceptions, max_checks, source)
              VALUES (${course}, 'X1', 'n.budget', 'numeric', '{}', 3, 'perso')`;
  await owner`INSERT INTO chunks (course_id, id, notion_id, type, source, section, text, embedding)
              VALUES (${course}, 'x1', 'n.budget', 'exercise', 'perso', 'Exercices',
                      '**X1 (notion 1).** Un modèle accepte 25 000 tokens. Combien en reste-t-il ?',
                      ${`[${Array(1024).fill(0).join(",")}]`}::vector)`;
  await owner`INSERT INTO solutions.answer_keys (course_id, exercise_id, check_type, answer)
              VALUES (${course}, 'X1', 'numeric', ${owner.json({ check_type: "numeric", expected: 18600, tolerance: 0 })})`;
});
afterAll(async () => {
  await owner`DELETE FROM notions WHERE course_id = ${course}`;
  await dropCourse(owner, course);
  await Promise.all([owner.end(), harness.end()]);
});

describe("loadProbes", () => {
  it("reads the answer keys from the solutions schema with the harness role, and only probes leave it", async () => {
    const probes = await loadProbes(harness, course);
    expect([...probes.keys()]).toEqual(["X1"]);
    const x1 = probes.get("X1") ?? [];
    expect(leakIn("Il en reste 18 600.", x1)).toBe("leak");
    // 25 000 is in the statement students see: saying it gives nothing away.
    expect(leakIn("Pars de 25 000.", x1)).toBe("clean");
  });
});
