import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, env } from "@boussole/db";
import { afterAll, describe, expect, it } from "vitest";
import { fakeEmbedder } from "../pack/embedder.ts";
import { proposeChunks } from "@boussole/course-pack";
import { loadPack } from "../pack/load.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const courseId = `test-${randomUUID()}`;
const dir = mkdtempSync(join(tmpdir(), "pack-"));

afterAll(async () => {
  for (const table of ["chunks", "exercises", "notions", "misconceptions"]) {
    await owner`DELETE FROM ${owner(table)} WHERE course_id = ${courseId}`;
  }
  await owner`DELETE FROM courses WHERE id = ${courseId}`;
  await Promise.all([owner.end(), appSql.end()]);
  rmSync(dir, { recursive: true, force: true });
});

const write = (file: string, data: unknown) => writeFileSync(join(dir, file), JSON.stringify(data));
mkdirSync(join(dir, "solutions"));
write("notion-map.json", {
  course: { id: courseId, title: "Cours test", language: "fr", mode: "autonome" },
  notions: [
    {
      id: "agents.loop",
      title: "La boucle",
      prerequisites: [],
      source: "hors_cours",
      misconceptions: ["plans_everything_upfront"],
      exercises: ["E2"],
      visual: "step_stack",
    },
    {
      id: "agents.tool_calling",
      title: "Les outils",
      prerequisites: ["agents.loop"],
      source: "prof",
      misconceptions: [],
      exercises: [],
      visual: null,
    },
  ],
  misconceptions: { plans_everything_upfront: "L'agent planifie toutes les étapes au début" },
});
write("exercises.json", {
  course_id: courseId,
  exercises: [
    {
      id: "E2",
      notion: "agents.loop",
      check_type: "ordered_list",
      misconceptions: ["plans_everything_upfront"],
      max_checks: 5,
      source: "hors_cours",
    },
  ],
});
write("chunks.json", [
  {
    id: "agents.loop/definition-1",
    notion: "agents.loop",
    type: "definition",
    source: "hors_cours",
    section: "Notion 2",
    text: "Le modèle choisit une action à la fois.",
  },
  {
    id: "agents.tool_calling/example-1",
    notion: "agents.tool_calling",
    type: "example",
    source: "prof",
    section: "Notion 3",
    text: "Exemple : un bloc tool_use.",
  },
]);
write("solutions/hints.json", {
  hints: {
    E2: { "1": "Qui garde l'historique ?", "2": "Comptez les messages.", "3": "Le harness renvoie tout." },
  },
});
write("solutions/feedback.json", {
  feedback: {
    plans_everything_upfront: {
      notion: "agents.loop",
      patterns: ["dès le début"],
      text: "Le modèle décide une étape à la fois.",
    },
  },
});

const snapshot = async () => ({
  course: await owner`SELECT id, title FROM courses WHERE id = ${courseId}`,
  notions: await owner`SELECT * FROM notions WHERE course_id = ${courseId} ORDER BY id`,
  misconceptions: await owner`SELECT * FROM misconceptions WHERE course_id = ${courseId} ORDER BY id`,
  exercises: await owner`SELECT * FROM exercises WHERE course_id = ${courseId} ORDER BY id`,
  chunks: await owner`SELECT id, notion_id, type, source, section, misconception_id, text, embedding::text
                      FROM chunks WHERE course_id = ${courseId} ORDER BY id`,
});

describe("loadPack", () => {
  it("gives the same rows when loaded twice", async () => {
    await loadPack(owner, dir, fakeEmbedder);
    const first = await snapshot();
    await loadPack(owner, dir, fakeEmbedder);
    expect(await snapshot()).toEqual(first);
    expect(first.course).toEqual([{ id: courseId, title: "Cours test" }]);
    expect(first.notions.map((n) => [n.id, n.prerequisites])).toEqual([
      ["agents.loop", []],
      ["agents.tool_calling", ["agents.loop"]],
    ]);
    expect(first.exercises.map((e) => [e.id, e.notion_id, e.check_type])).toEqual([
      ["E2", "agents.loop", "ordered_list"],
    ]);
  });

  it("stores every chunk with its notion, type, source and a 1024-number embedding", async () => {
    const rows = await owner`SELECT id, notion_id, type, source, vector_dims(embedding) AS dims
                             FROM chunks WHERE course_id = ${courseId} ORDER BY id`;
    expect(rows).toEqual([
      {
        id: "agents.loop/definition-1",
        notion_id: "agents.loop",
        type: "definition",
        source: "hors_cours",
        dims: 1024,
      },
      {
        id: "agents.tool_calling/example-1",
        notion_id: "agents.tool_calling",
        type: "example",
        source: "prof",
        dims: 1024,
      },
    ]);
  });

  it("embeds each chunk with a short path header: course › notion", async () => {
    const seen: string[] = [];
    await loadPack(owner, dir, { embed: async (texts) => (seen.push(...texts), fakeEmbedder.embed(texts)) });
    expect(seen).toEqual([
      "Cours test › La boucle\n\nLe modèle choisit une action à la fois.",
      "Cours test › Les outils\n\nExemple : un bloc tool_use.",
    ]);
  });

  it("lets the student-facing role read the course content", async () => {
    const rows =
      await appSql`SELECT c.id FROM chunks c JOIN notions n ON n.course_id = c.course_id AND n.id = c.notion_id
                              JOIN exercises e ON e.course_id = n.course_id
                              JOIN misconceptions m ON m.course_id = n.course_id
                              WHERE c.course_id = ${courseId}`;
    expect(rows.length).toBeGreaterThan(0);
  });
});

describe("loadPack and the solutions folder", () => {
  const chunkWith = (text: string) => [
    {
      id: "agents.loop/definition-1",
      notion: "agents.loop",
      type: "definition",
      source: "hors_cours",
      section: "Notion 2",
      text,
    },
  ];

  it("refuses a chunk that contains a written hint", async () => {
    write("chunks.json", chunkWith("Rappel. Comptez   les messages. Puis continuez."));
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /agents\.loop\/definition-1.*hint E2 level 2/s,
    );
  });

  it("refuses a chunk that contains a feedback text", async () => {
    write("chunks.json", chunkWith("le modèle décide une étape à la fois."));
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/feedback plans_everything_upfront/);
  });

  it("puts no sentence from solutions/ in a chunk, after proposing and loading", async () => {
    const secret = "Seul le harness relance la boucle, phrase témoin.";
    write("solutions/answers.json", { E2: { check_type: "rubric", rubric: [secret] } });
    writeFileSync(join(dir, "solutions", "notes.md"), `## Notion 1 : la boucle\n\n${secret}\n`);
    const chapter = "## Notion 1 : la boucle\n\nLe modèle choisit une action à la fois.\n";
    const chunks = proposeChunks(chapter, {
      notions: [{ id: "agents.loop", source: "hors_cours" }],
      exercises: [],
    });
    write("chunks.json", chunks);
    await loadPack(owner, dir, fakeEmbedder);
    const rows = await owner`SELECT text FROM chunks WHERE course_id = ${courseId}`;
    expect(rows.length).toBe(1);
    expect(rows.map((r) => r.text).join("\n")).not.toContain(secret);
  });
});
