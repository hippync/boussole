import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { connect, env, type Sql } from "@boussole/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createQuiz } from "../../packages/harness/src/checks/quiz.ts";
import { fakeEmbedder } from "../../packages/harness/src/loop/embedder.ts";
import { proposeChunks } from "@boussole/course-pack";
import { loadPack } from "../pack/load.ts";
import { createStudent, dropCourse } from "../../test/fixtures.ts";

const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const harness = connect(env("HARNESS_DATABASE_URL"));
const courseId = `test-${randomUUID()}`;
const dir = mkdtempSync(join(tmpdir(), "pack-"));

afterAll(async () => {
  for (const table of ["chunks", "exercises", "notions", "misconceptions"]) {
    await owner`DELETE FROM ${owner(table)} WHERE course_id = ${courseId}`;
  }
  await owner`DELETE FROM courses WHERE id = ${courseId}`;
  await Promise.all([owner.end(), appSql.end(), harness.end()]);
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
const answers = { E2: { check_type: "ordered_list", expected: ["observer", "agir"] } };
write("solutions/answers.json", answers);
write("solutions/feedback.json", {
  feedback: {
    plans_everything_upfront: {
      notion: "agents.loop",
      patterns: ["dès le début"],
      text: "Le modèle décide une étape à la fois.",
    },
  },
});
const quizQuestions = ["agents.loop", "agents.tool_calling"].flatMap((notion, n) =>
  [1, 2, 3].map((i) => ({
    id: `n${n + 1}-q${i}`,
    notion,
    text: `Question ${i} ?`,
    options: ["Oui", "Non", "Parfois"],
  })),
);
const quizAnswers = quizQuestions.map((q) => ({ question: q.id, correct: 1, why: "Parce que." }));
write("quiz.json", { course_id: courseId, questions: quizQuestions });
write("solutions/quiz-answers.json", { _warning: "Réservé au harness.", answers: quizAnswers });
const loopVisual = {
  template: "step_stack",
  notion: "agents.loop",
  title: "LA BOUCLE",
  min_hint_level: 0,
  chunk_ids: ["agents.loop/definition-1"],
  steps: [
    { stack: [{ tag: "USER", text: "Une action à la fois", tone: "accent" }], caption: "Le modèle choisit." },
  ],
};
write("visuals.json", { course_id: courseId, visuals: [loopVisual] });

const snapshot = async (course = courseId) => ({
  course: await owner`SELECT id, title FROM courses WHERE id = ${course}`,
  notions: await owner`SELECT * FROM notions WHERE course_id = ${course} ORDER BY id`,
  misconceptions: await owner`SELECT * FROM misconceptions WHERE course_id = ${course} ORDER BY id`,
  exercises: await owner`SELECT * FROM exercises WHERE course_id = ${course} ORDER BY id`,
  chunks:
    await owner`SELECT id, notion_id, type, source, section, misconception_id, text, position, embedding::text
                      FROM chunks WHERE course_id = ${course} ORDER BY id`,
  answerKeys:
    await owner`SELECT * FROM solutions.answer_keys WHERE course_id = ${course} ORDER BY exercise_id`,
  hints:
    await owner`SELECT * FROM solutions.written_hints WHERE course_id = ${course} ORDER BY exercise_id, level`,
  feedback: await owner`SELECT * FROM solutions.feedback WHERE course_id = ${course}`,
  quiz: await owner`SELECT * FROM quiz_questions WHERE course_id = ${course} ORDER BY id`,
  quizAnswers:
    await owner`SELECT * FROM solutions.quiz_answers WHERE course_id = ${course} ORDER BY question_id`,
  visuals: await owner`SELECT * FROM notion_visuals WHERE course_id = ${course} ORDER BY notion_id, position`,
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

  it("keeps the course's trace rows when loaded again (#45)", async () => {
    await loadPack(owner, dir, fakeEmbedder);
    const user = await createStudent(owner, courseId);
    try {
      await harness`INSERT INTO traces (user_id, course_id, exercise_id, notion_id, action, steps, hint_level,
                                        llm_calls, tokens, latency_ms)
                    VALUES (${user}, ${courseId}, 'E2', 'agents.loop', 'ask_hint', '{gate}', 0, 0, 0, 1)`;
      await loadPack(owner, dir, fakeEmbedder);
      expect(await owner`SELECT exercise_id FROM traces WHERE user_id = ${user}`).toEqual([
        { exercise_id: "E2" },
      ]);
    } finally {
      await owner`DELETE FROM users WHERE id = ${user}`;
    }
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

  it("stores the file order of notions and chunks, and fills it in a database loaded without it (#80)", async () => {
    const order = async () => ({
      notions: await owner`SELECT id, position FROM notions WHERE course_id = ${courseId} ORDER BY id`,
      chunks: await owner`SELECT id, position FROM chunks WHERE course_id = ${courseId} ORDER BY id`,
    });
    const expected = {
      notions: [
        { id: "agents.loop", position: 1 },
        { id: "agents.tool_calling", position: 2 },
      ],
      chunks: [
        { id: "agents.loop/definition-1", position: 1 },
        { id: "agents.tool_calling/example-1", position: 2 },
      ],
    };
    expect(await order()).toEqual(expected);
    const user = await createStudent(owner, courseId);
    try {
      await harness`INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level)
                    VALUES (${user}, ${courseId}, 'E2', 2)`;
      const states = () => owner`SELECT * FROM hint_state WHERE user_id = ${user}`;
      const before = await states();
      await owner`UPDATE notions SET position = NULL WHERE course_id = ${courseId}`;
      await owner`UPDATE chunks SET position = NULL WHERE course_id = ${courseId}`;
      await loadPack(owner, dir, fakeEmbedder);
      expect(await order()).toEqual(expected);
      expect(await states()).toEqual(before);
    } finally {
      await owner`DELETE FROM users WHERE id = ${user}`;
    }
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
    write("solutions/answers.json", { E2: { check_type: "ordered_list", expected: [secret] } });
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

describe("loadPack into the solutions schema", () => {
  const validChunks = [
    {
      id: "agents.loop/definition-1",
      notion: "agents.loop",
      type: "definition",
      source: "hors_cours",
      section: "Notion 2",
      text: "Le modèle choisit une action à la fois.",
    },
  ];
  const hints = {
    E2: { "1": "Qui garde l'historique ?", "2": "Comptez les messages.", "3": "Le harness renvoie tout." },
  };
  const feedback = {
    plans_everything_upfront: {
      notion: "agents.loop",
      patterns: ["dès le début"],
      text: "Le modèle décide une étape à la fois.",
    },
  };
  const reset = () => {
    write("chunks.json", validChunks);
    write("solutions/answers.json", answers);
    write("solutions/hints.json", { _warning: "Réservé au harness.", hints });
    write("solutions/feedback.json", { _warning: "Réservé au harness.", feedback });
  };

  it("writes answer keys, three written hints per exercise and feedback, read by the harness role", async () => {
    reset();
    write("solutions/answers.json", { _warning: "Réservé au harness.", ...answers });
    await loadPack(owner, dir, fakeEmbedder);
    expect(
      await harness`SELECT exercise_id, check_type, answer FROM solutions.answer_keys
                         WHERE course_id = ${courseId}`,
    ).toEqual([{ exercise_id: "E2", check_type: "ordered_list", answer: answers.E2 }]);
    expect(
      await harness`SELECT exercise_id, level, body FROM solutions.written_hints
                    WHERE course_id = ${courseId} ORDER BY level`,
    ).toEqual([
      { exercise_id: "E2", level: 1, body: hints.E2["1"] },
      { exercise_id: "E2", level: 2, body: hints.E2["2"] },
      { exercise_id: "E2", level: 3, body: hints.E2["3"] },
    ]);
    expect(
      await harness`SELECT misconception_id, notion_id, body, patterns FROM solutions.feedback
                    WHERE course_id = ${courseId}`,
    ).toEqual([
      {
        misconception_id: "plans_everything_upfront",
        notion_id: "agents.loop",
        body: feedback.plans_everything_upfront.text,
        patterns: ["dès le début"],
      },
    ]);
  });

  it("gives the same solutions rows when loaded twice", async () => {
    reset();
    await loadPack(owner, dir, fakeEmbedder);
    const first = await snapshot();
    await loadPack(owner, dir, fakeEmbedder);
    expect(await snapshot()).toEqual(first);
  });

  it("refuses an exercise with a missing hint level", async () => {
    reset();
    write("solutions/hints.json", { hints: { E2: { "1": "Un.", "2": "Deux." } } });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/hints\.json is not valid.*E2.*3/s);
  });

  it("refuses an unknown check type", async () => {
    reset();
    write("solutions/answers.json", { E2: { check_type: "fuzzy", expected: ["agir"] } });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/answers\.json is not valid.*E2/s);
  });

  it("refuses an exercise without an answer key", async () => {
    reset();
    write("solutions/answers.json", {});
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/E2 has no answer key/);
  });

  it("refuses an answer key whose check type differs from the exercise's", async () => {
    reset();
    write("solutions/answers.json", { E2: { check_type: "exact", expected: "agir" } });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /E2 is ordered_list in exercises\.json but exact in solutions\/answers\.json/,
    );
  });

  it("refuses an exercise without written hints", async () => {
    reset();
    write("solutions/hints.json", { hints: {} });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/E2 has no written hints/);
  });

  it("refuses a misconception without feedback", async () => {
    reset();
    write("solutions/feedback.json", { feedback: {} });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /plans_everything_upfront has no feedback/,
    );
  });

  it("refuses answers, hints or feedback for an exercise or misconception it does not know", async () => {
    reset();
    write("solutions/answers.json", { ...answers, E99: { check_type: "exact", expected: "x" } });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/answer key for unknown exercise E99/);
    reset();
    write("solutions/feedback.json", {
      feedback: { ...feedback, unknown_idea: { ...feedback.plans_everything_upfront } },
    });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /feedback for unknown misconception unknown_idea/,
    );
  });
});

describe("loadPack and the mastery quiz", () => {
  const reset = () => {
    write("chunks.json", [
      {
        id: "agents.loop/definition-1",
        notion: "agents.loop",
        type: "definition",
        source: "hors_cours",
        section: "Notion 2",
        text: "Le modèle choisit une action à la fois.",
      },
    ]);
    write("solutions/answers.json", answers);
    write("solutions/hints.json", {
      hints: {
        E2: {
          "1": "Qui garde l'historique ?",
          "2": "Comptez les messages.",
          "3": "Le harness renvoie tout.",
        },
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
    write("quiz.json", { course_id: courseId, questions: quizQuestions });
    write("solutions/quiz-answers.json", { answers: quizAnswers });
  };

  it("shows questions and options to the app role, in quiz.json order within each notion", async () => {
    reset();
    await loadPack(owner, dir, fakeEmbedder);
    const rows = await appSql`SELECT id, notion_id, position, options FROM quiz_questions
                              WHERE course_id = ${courseId} ORDER BY notion_id, position`;
    expect(rows.map((r) => [r.notion_id, r.position, r.id])).toEqual([
      ["agents.loop", 1, "n1-q1"],
      ["agents.loop", 2, "n1-q2"],
      ["agents.loop", 3, "n1-q3"],
      ["agents.tool_calling", 1, "n2-q1"],
      ["agents.tool_calling", 2, "n2-q2"],
      ["agents.tool_calling", 3, "n2-q3"],
    ]);
    expect(rows[0]?.options).toEqual(["Oui", "Non", "Parfois"]);
  });

  it("puts each correct option in solutions only, read by the harness role", async () => {
    reset();
    await loadPack(owner, dir, fakeEmbedder);
    const answerRows = await harness`SELECT question_id, correct, why FROM solutions.quiz_answers
                                     WHERE course_id = ${courseId} ORDER BY question_id`;
    expect(answerRows).toEqual(
      quizAnswers.map((a) => ({ question_id: a.question, correct: 1, why: "Parce que." })),
    );
    await expect(appSql`SELECT * FROM solutions.quiz_answers`).rejects.toThrow(/permission denied/);
    const columns = await owner`SELECT column_name FROM information_schema.columns
                                WHERE table_schema = 'public' AND table_name = 'quiz_questions'`;
    expect(columns.map((c) => c.column_name).sort()).toEqual([
      "course_id",
      "id",
      "notion_id",
      "options",
      "position",
      "text",
    ]);
  });

  it("refuses a notion without 3 questions", async () => {
    reset();
    write("quiz.json", { course_id: courseId, questions: quizQuestions.slice(1) });
    write("solutions/quiz-answers.json", { answers: quizAnswers.slice(1) });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /Notion agents\.loop has 2 quiz questions in quiz\.json, not 3/,
    );
  });

  it("refuses a question for an unknown notion", async () => {
    reset();
    const stray = { id: "stray", notion: "agents.memory", text: "Question ?", options: ["Oui", "Non"] };
    write("quiz.json", { course_id: courseId, questions: [...quizQuestions, stray] });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /Quiz question stray is for unknown notion agents\.memory/,
    );
  });

  it("refuses a question without an answer, and an answer for an unknown question", async () => {
    reset();
    write("solutions/quiz-answers.json", { answers: quizAnswers.slice(1) });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /Quiz question n1-q1 has no answer in solutions\/quiz-answers\.json/,
    );
    write("solutions/quiz-answers.json", {
      answers: [...quizAnswers, { question: "q99", correct: 0, why: "x" }],
    });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/answer for unknown question q99/);
  });

  it("refuses a question answered twice", async () => {
    reset();
    write("solutions/quiz-answers.json", { answers: [...quizAnswers, quizAnswers[0]] });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/answers question n1-q1 twice/);
  });

  it("refuses a correct option that is not one of the question's options", async () => {
    reset();
    write("solutions/quiz-answers.json", {
      answers: quizAnswers.map((a, i) => (i === 0 ? { ...a, correct: 3 } : a)),
    });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/n1-q1 has no option 3 \(it has 3\)/);
  });

  it("refuses « Je ne sais pas » among the options", async () => {
    reset();
    write("quiz.json", {
      course_id: courseId,
      questions: quizQuestions.map((q, i) => (i === 0 ? { ...q, options: ["Oui", "Je ne sais pas"] } : q)),
    });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/quiz\.json is not valid/);
  });
});

describe("loadPack and the notion visuals", () => {
  const e2Chunk = {
    id: "agents.loop/exercise-1",
    notion: "agents.loop",
    type: "exercise",
    source: "hors_cours",
    section: "Exercices",
    text: "**E2 (notion 2).** Le harness renvoie 7 messages au modèle.",
  };
  const step = (text: string) => [
    { stack: [{ tag: "USER", text, tone: "neutral" }], caption: "Le modèle choisit." },
  ];
  const reset = () => {
    write("chunks.json", [
      {
        id: "agents.loop/definition-1",
        notion: "agents.loop",
        type: "definition",
        source: "hors_cours",
        section: "Notion 2",
        text: "Le modèle choisit une action à la fois.",
      },
      e2Chunk,
    ]);
    write("solutions/answers.json", answers);
    write("solutions/hints.json", {
      hints: {
        E2: {
          "1": "Qui garde l'historique ?",
          "2": "Comptez les messages.",
          "3": "Le harness renvoie tout.",
        },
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
    write("quiz.json", { course_id: courseId, questions: quizQuestions });
    write("solutions/quiz-answers.json", { answers: quizAnswers });
    write("visuals.json", { course_id: courseId, visuals: [loopVisual] });
  };
  const withVisuals = (...visuals: unknown[]) => write("visuals.json", { course_id: courseId, visuals });

  it("shows each visual to the app role, with its template, hint level and cited chunks", async () => {
    reset();
    await loadPack(owner, dir, fakeEmbedder);
    expect(
      await appSql`SELECT notion_id, position, template, min_hint_level, chunk_ids, visual FROM notion_visuals
                   WHERE course_id = ${courseId}`,
    ).toEqual([
      {
        notion_id: "agents.loop",
        position: 1,
        template: "step_stack",
        min_hint_level: 0,
        chunk_ids: ["agents.loop/definition-1"],
        visual: loopVisual,
      },
    ]);
  });

  it("refuses a visual that cites an unknown chunk", async () => {
    reset();
    withVisuals({ ...loopVisual, chunk_ids: ["agents.loop/definition-1", "agents.loop/example-9"] });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /agents\.loop visual cites unknown chunk agents\.loop\/example-9/,
    );
  });

  it("refuses a visual that reuses a number from its notion's exercise statement", async () => {
    reset();
    withVisuals({ ...loopVisual, steps: step("Le harness renvoie 7 messages") });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /agents\.loop visual shows 7, from its notion's exercises/,
    );
  });

  it("refuses a visual that shows an answer from its notion's answer key", async () => {
    reset();
    withVisuals({ ...loopVisual, steps: step("Agir") });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /agents\.loop visual shows agir, from its notion's exercises/,
    );
  });

  it("does not count the exercise's lead, « E2 (notion 2) », as one of its values", async () => {
    reset();
    withVisuals({ ...loopVisual, steps: step("Notion 2 : la boucle") });
    await expect(loadPack(owner, dir, fakeEmbedder)).resolves.toBeUndefined();
  });

  it("refuses a notion without the visual notion-map.json names, or with another template", async () => {
    reset();
    withVisuals();
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /Notion agents\.loop has no step_stack visual in visuals\.json/,
    );
    const gauge = {
      template: "gauge",
      notion: "agents.tool_calling",
      title: "BUDGET",
      min_hint_level: 0,
      chunk_ids: ["agents.loop/definition-1"],
      limit: 900,
      unit: "tokens",
      segments: [{ id: "s", label: "Système", value: 300, removable: false }],
    };
    withVisuals(loopVisual, gauge);
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /Notion agents\.tool_calling has a gauge visual, but notion-map\.json names null/,
    );
  });

  it("refuses a visual for an unknown notion", async () => {
    reset();
    withVisuals(loopVisual, { ...loopVisual, notion: "agents.memory" });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /visual is for unknown notion agents\.memory/,
    );
  });
});

describe("loadPack and the students' state (#52)", () => {
  const LOOP = "agents.loop";
  const TOOLS = "agents.tool_calling";
  type PackExercise = {
    id: string;
    notion: string;
    check_type: string;
    max_checks: number;
    misconceptions?: string[];
    source?: string;
  };
  const e2 = { id: "E2", notion: LOOP, check_type: "ordered_list", max_checks: 5 };
  const e3 = { id: "E3", notion: TOOLS, check_type: "exact", max_checks: 5 };
  const e2Key = { check_type: "ordered_list", expected: ["observer", "agir"] };
  const e3Key = { check_type: "exact", expected: "mot-invente" };
  const hintsOf = (id: string) => ({ "1": `Un, ${id}.`, "2": `Deux, ${id}.`, "3": `Trois, ${id}.` });

  /** Writes a whole valid pack with these notions and exercises. The first notion has the chunk and the visual. */
  const writePack = ({
    course = courseId,
    notions = [LOOP, TOOLS],
    notionChanges = {} as Record<string, object>,
    exercises = [e2, e3] as PackExercise[],
    keys = { E2: e2Key, E3: e3Key } as Record<string, unknown>,
    hints = {} as Record<string, unknown>,
    feedbackNotion = undefined as string | undefined,
    visualCount = 1,
  } = {}) => {
    const chunkId = `${notions[0]}/definition-1`;
    write("notion-map.json", {
      course: { id: course, title: "Cours test" },
      notions: notions.map((id) => ({
        id,
        title: `Titre ${id}`,
        prerequisites: [],
        source: "prof",
        misconceptions: [],
        exercises: exercises.filter((e) => e.notion === id).map((e) => e.id),
        visual: id === notions[0] ? "step_stack" : null,
        ...notionChanges[id],
      })),
      misconceptions: { plans_everything_upfront: "Tout est prévu au début" },
    });
    write("exercises.json", {
      course_id: course,
      exercises: exercises.map((e) => ({ misconceptions: [], source: "prof", ...e })),
    });
    write("chunks.json", [
      {
        id: chunkId,
        notion: notions[0],
        type: "definition",
        source: "prof",
        section: "Notion",
        text: "Une action à la fois.",
      },
    ]);
    const ids = exercises.map((e) => e.id);
    write("solutions/answers.json", Object.fromEntries(ids.map((id) => [id, keys[id]])));
    write("solutions/hints.json", {
      hints: Object.fromEntries(ids.map((id) => [id, hints[id] ?? hintsOf(id)])),
    });
    write("solutions/feedback.json", {
      feedback: {
        plans_everything_upfront: {
          notion: feedbackNotion ?? notions[0],
          patterns: ["tout prévu"],
          text: "Une étape.",
        },
      },
    });
    const questions = notions.flatMap((notion, n) =>
      [1, 2, 3].map((i) => ({
        id: `n${n + 1}-q${i}`,
        notion,
        text: `Question ${i} ?`,
        options: ["Oui", "Non"],
      })),
    );
    write("quiz.json", { course_id: course, questions });
    write("solutions/quiz-answers.json", {
      answers: questions.map((q) => ({ question: q.id, correct: 1, why: "Parce que." })),
    });
    write("visuals.json", {
      course_id: course,
      visuals: notions
        .slice(0, visualCount)
        .map((notion) => ({ ...loopVisual, notion, chunk_ids: [chunkId] })),
    });
  };

  const users: string[] = [];
  /** A new student with a used hint ladder on each of these exercises. */
  const studentOn = (...exercises: string[]) => studentOf(courseId, ...exercises);
  const studentOf = async (course: string, ...exercises: string[]) => {
    const user = await createStudent(owner, course);
    users.push(user);
    for (const id of exercises) {
      await harness`INSERT INTO hint_state (user_id, course_id, exercise_id, hint_level, attempts, checks_used,
                                            last_hint_at, leak_score, updated_at)
                    VALUES (${user}, ${course}, ${id}, 2, 4, 3, '2026-01-02T03:04:05Z', 0.25,
                            '2026-01-02T03:04:06Z')`;
    }
    return user;
  };
  const statesOf = (user: string) =>
    owner`SELECT * FROM hint_state WHERE user_id = ${user} ORDER BY exercise_id`;

  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  beforeEach(async () => {
    writePack();
    await loadPack(owner, dir, fakeEmbedder);
    log.mockClear();
  });
  afterEach(async () => {
    await owner`DELETE FROM users WHERE id = ANY(${users.splice(0)})`;
  });
  afterAll(() => log.mockRestore());

  it("keeps every hint state as it was when the same pack is loaded again", async () => {
    const user = await studentOn("E2", "E3");
    const before = await statesOf(user);
    await loadPack(owner, dir, fakeEmbedder);
    expect(before).toHaveLength(2);
    expect(await statesOf(user)).toEqual(before);
    expect(log).not.toHaveBeenCalled();
  });

  it("keeps the hint state of an exercise whose check type, key, hints and checks changed", async () => {
    const user = await studentOn("E2");
    const before = await statesOf(user);
    const key = { check_type: "set", expected: ["nord", "sud"] };
    writePack({
      exercises: [{ ...e2, check_type: "set", max_checks: 2 }, e3],
      keys: { E2: key, E3: e3Key },
      hints: { E2: hintsOf("nouveau") },
    });
    await loadPack(owner, dir, fakeEmbedder);
    expect(await statesOf(user)).toEqual(before);
    const { exercises, answerKeys, hints } = await snapshot();
    expect(exercises.find((e) => e.id === "E2")).toMatchObject({ check_type: "set", max_checks: 2 });
    expect(answerKeys.find((k) => k.exercise_id === "E2")).toMatchObject({ check_type: "set", answer: key });
    expect(hints.filter((h) => h.exercise_id === "E2").map((h) => h.body)).toEqual(
      Object.values(hintsOf("nouveau")),
    );
  });

  it("keeps the hint state of an exercise that moves out of a notion removed from the pack", async () => {
    const user = await studentOn("E3");
    const before = await statesOf(user);
    writePack({ notions: [LOOP], exercises: [e2, { ...e3, notion: LOOP }] });
    await loadPack(owner, dir, fakeEmbedder);
    expect(await statesOf(user)).toEqual(before);
    const { notions, exercises } = await snapshot();
    expect(notions.map((n) => n.id)).toEqual([LOOP]);
    expect(exercises.map((e) => [e.id, e.notion_id])).toEqual([
      ["E2", LOOP],
      ["E3", LOOP],
    ]);
  });

  describe("quiz results (#81)", () => {
    const quiz = createQuiz({ app: appSql, harness });
    const key = (userId: string) => ({ userId, courseId });
    /** A student who answered every question right on both notions. */
    const quizzed = async () => {
      const user = await studentOn();
      for (const [notionId, n] of [
        [LOOP, "n1"],
        [TOOLS, "n2"],
      ] as const) {
        const answers = [1, 2, 3].map((i) => ({ questionId: `${n}-q${i}`, choice: 1 }));
        expect(await quiz.submit({ ...key(user), notionId, answers })).toMatchObject({ ok: true });
      }
      return user;
    };
    const resultsOf = (user: string) =>
      owner`SELECT * FROM quiz_submissions WHERE user_id = ${user} ORDER BY id`;
    const mastered = [
      { notion_id: LOOP, status: "mastered" },
      { notion_id: TOOLS, status: "mastered" },
    ];

    it("stay as they were, status included, when the same pack is loaded again", async () => {
      const user = await quizzed();
      const before = await resultsOf(user);
      await loadPack(owner, dir, fakeEmbedder);
      expect(before).toHaveLength(2);
      expect(await resultsOf(user)).toEqual(before);
      expect(await quiz.statuses(key(user))).toEqual(mastered);
    });

    it("stay when a question is reworded, its answer corrected, and another replaced", async () => {
      const user = await quizzed();
      const before = await resultsOf(user);
      // Question 1 is reworded and its answer corrected; question 2 leaves and question 9 takes its place.
      const questions = [LOOP, TOOLS].flatMap((notion, n) =>
        [1, 2, 3].map((i) => ({
          id: n === 0 && i === 2 ? "n1-q9" : `n${n + 1}-q${i}`,
          notion,
          text: n === 0 && i === 1 ? "Reformulée ?" : `Question ${i} ?`,
          options: ["Oui", "Non"],
        })),
      );
      write("quiz.json", { course_id: courseId, questions });
      write("solutions/quiz-answers.json", {
        answers: questions.map((q) => ({
          question: q.id,
          correct: q.id === "n1-q1" ? 0 : 1,
          why: "Parce que.",
        })),
      });
      await loadPack(owner, dir, fakeEmbedder);
      expect(await resultsOf(user)).toEqual(before);
      expect(await quiz.statuses(key(user))).toEqual(mastered);

      // The next submission is graded on the new questions, and only then does the status move.
      const submit = (second: string) =>
        quiz.submit({
          ...key(user),
          notionId: LOOP,
          answers: ["n1-q1", second, "n1-q3"].map((questionId) => ({ questionId, choice: 1 })),
        });
      expect(await submit("n1-q2")).toEqual({ ok: false, error: "invalid_answers" });
      expect(await submit("n1-q9")).toMatchObject({ ok: true, correction: { score: 2, mastered: false } });
      expect((await quiz.statuses(key(user)))[0]).toEqual({ notion_id: LOOP, status: "not_mastered" });
    });

    it("stay when their notion leaves the pack, and count again if it returns", async () => {
      const user = await quizzed();
      const before = await resultsOf(user);
      writePack({ notions: [LOOP], exercises: [e2] });
      await loadPack(owner, dir, fakeEmbedder);
      expect(await resultsOf(user)).toEqual(before);
      expect(await quiz.statuses(key(user))).toEqual(mastered.slice(0, 1));
      writePack();
      await loadPack(owner, dir, fakeEmbedder);
      expect(await quiz.statuses(key(user))).toEqual(mastered);
    });
  });

  it("removes an exercise that left the pack with its hint states, and says how many", async () => {
    const user = await studentOn("E2", "E3");
    const other = await studentOn("E3");
    await harness`INSERT INTO traces (user_id, course_id, exercise_id, notion_id, action, steps, hint_level,
                                      llm_calls, tokens, latency_ms)
                  VALUES (${user}, ${courseId}, 'E3', ${TOOLS}, 'ask_hint', '{gate}', 0, 0, 0, 1)`;
    writePack({ exercises: [e2] });
    await loadPack(owner, dir, fakeEmbedder);
    expect((await statesOf(user)).map((s) => s.exercise_id)).toEqual(["E2"]);
    expect(await statesOf(other)).toEqual([]);
    const { exercises, answerKeys, hints } = await snapshot();
    expect(exercises.map((e) => e.id)).toEqual(["E2"]);
    expect(answerKeys.map((k) => k.exercise_id)).toEqual(["E2"]);
    expect(hints.map((h) => h.exercise_id)).toEqual(["E2", "E2", "E2"]);
    expect(await owner`SELECT exercise_id FROM traces WHERE user_id = ${user}`).toEqual([
      { exercise_id: "E3" },
    ]);
    expect(log.mock.calls).toEqual([["Hint states deleted with exercises no longer in the pack: 2 (E3)."]]);
  });

  it("says nothing when the removed exercise had no hint state", async () => {
    await studentOn("E2");
    writePack({ exercises: [e2] });
    await loadPack(owner, dir, fakeEmbedder);
    expect((await snapshot()).exercises.map((e) => e.id)).toEqual(["E2"]);
    expect(log).not.toHaveBeenCalled();
  });

  it("changes nothing and says nothing when the load fails half way", async () => {
    const user = await studentOn("E2", "E3");
    const before = { content: await snapshot(), states: await statesOf(user) };
    // The unknown notion breaks a foreign key on the feedback insert, after E3 and its hint state are deleted.
    writePack({ exercises: [{ ...e2, max_checks: 1 }], feedbackNotion: "agents.memory" });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/feedback.*foreign key/);
    expect({ content: await snapshot(), states: await statesOf(user) }).toEqual(before);
    expect(log).not.toHaveBeenCalled();
  });

  it("refuses a notion or an exercise listed twice", async () => {
    writePack({ exercises: [e2, e3, { ...e2, max_checks: 1 }] });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(/exercises\.json has exercise E2 twice/);
    writePack({ notions: [LOOP, TOOLS, TOOLS] });
    await expect(loadPack(owner, dir, fakeEmbedder)).rejects.toThrow(
      /notion-map\.json has notion agents\.tool_calling twice/,
    );
  });

  it("leaves every row of another course with the same exercise IDs unchanged", async () => {
    const other = `test-${randomUUID()}`;
    try {
      writePack({
        course: other,
        notions: ["reseaux.couches", "reseaux.paquets"],
        exercises: [
          { ...e2, notion: "reseaux.couches" },
          { ...e3, notion: "reseaux.paquets" },
        ],
      });
      await loadPack(owner, dir, fakeEmbedder);
      const otherStudent = await studentOf(other, "E2", "E3");
      const before = { content: await snapshot(other), states: await statesOf(otherStudent) };
      expect(before.states).toHaveLength(2);
      const expectUnchanged = async () =>
        expect({ content: await snapshot(other), states: await statesOf(otherStudent) }).toEqual(before);

      await studentOn("E3");
      writePack();
      await loadPack(owner, dir, fakeEmbedder);
      await expectUnchanged();
      writePack({ exercises: [{ ...e2, max_checks: 1 }, e3], hints: { E2: hintsOf("nouveau") } });
      await loadPack(owner, dir, fakeEmbedder);
      await expectUnchanged();
      expect(log).not.toHaveBeenCalled();
      writePack({ notions: [LOOP], exercises: [e2] });
      await loadPack(owner, dir, fakeEmbedder);
      await expectUnchanged();
      // One, not two: the other course's hint state on its own E3 is not counted.
      expect(log.mock.calls).toEqual([["Hint states deleted with exercises no longer in the pack: 1 (E3)."]]);
    } finally {
      await owner`DELETE FROM users WHERE id = ANY(${users.splice(0)})`;
      await owner`DELETE FROM misconceptions WHERE course_id = ${other}`;
      await dropCourse(owner, other);
    }
  });

  it("stores every new value when all the columns of a notion and an exercise change", async () => {
    const rows = async () => {
      const { notions, exercises } = await snapshot();
      return { notion: notions.find((n) => n.id === TOOLS), exercise: exercises.find((e) => e.id === "E3") };
    };
    const before = await rows();
    const notion = {
      title: "Nouveau titre",
      source: "hors_cours",
      prerequisites: [LOOP],
      misconceptions: ["plans_everything_upfront"],
      visual: "step_stack",
    };
    const exercise = {
      check_type: "set",
      misconceptions: ["plans_everything_upfront"],
      max_checks: 2,
      source: "hors_cours",
    };
    writePack({
      notions: [TOOLS, LOOP],
      notionChanges: { [TOOLS]: notion },
      exercises: [e2, { id: "E3", notion: LOOP, ...exercise }],
      keys: { E2: e2Key, E3: { check_type: "set", expected: ["nord", "sud"] } },
    });
    await loadPack(owner, dir, fakeEmbedder);
    const after = await rows();
    expect(after).toEqual({
      notion: { course_id: courseId, id: TOOLS, position: 1, ...notion },
      exercise: { course_id: courseId, id: "E3", notion_id: LOOP, ...exercise },
    });
    // A column added later must be changed here too, and so be part of the update in place.
    for (const table of ["notion", "exercise"] as const) {
      const unchanged = Object.keys(after[table] ?? {}).filter((column) =>
        isDeepStrictEqual(after[table]?.[column], before[table]?.[column]),
      );
      expect(unchanged.sort()).toEqual(["course_id", "id"]);
    }
  });

  it("says nothing when the commit fails after every step of the load", async () => {
    const user = await studentOn("E3");
    const before = await statesOf(user);
    // The real transaction, which fails once the loader's last step is done.
    const failingCommit = {
      begin: (load: (tx: unknown) => Promise<unknown>) =>
        owner.begin(async (tx) => {
          await load(tx);
          throw new Error("commit failed");
        }),
    } as unknown as Sql;
    writePack({ exercises: [e2] });
    await expect(loadPack(failingCommit, dir, fakeEmbedder)).rejects.toThrow("commit failed");
    expect(log).not.toHaveBeenCalled();
    expect(await statesOf(user)).toEqual(before);
  });

  it("counts a hint state that a turn is adding while the exercise is removed", async () => {
    const user = await studentOn();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let inserted!: (pid: number) => void;
    const turnPid = new Promise<number>((r) => (inserted = r));
    const turn = harness.begin(async (tx) => {
      await tx`INSERT INTO hint_state (user_id, course_id, exercise_id) VALUES (${user}, ${courseId}, 'E3')`;
      const [row] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      inserted(row?.pid ?? 0);
      await held;
    });
    const pid = await turnPid;
    writePack({ exercises: [e2] });
    const load = loadPack(owner, dir, fakeEmbedder);
    try {
      await vi.waitFor(
        async () =>
          expect(
            await owner`SELECT 1 FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`,
          ).toHaveLength(1),
        { timeout: 3000 },
      );
    } finally {
      release();
      await Promise.all([turn, load]);
    }
    expect(await statesOf(user)).toEqual([]);
    expect(log.mock.calls).toEqual([["Hint states deleted with exercises no longer in the pack: 1 (E3)."]]);
  });
});
