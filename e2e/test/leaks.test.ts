import { describe, expect, it } from "vitest";
import { type Answer, leaksIn, problemsOf } from "../src/leaks.ts";

const locked = new Map([["hint 1", "Marque-Été du rucher"]]);
const page = "http://127.0.0.1:4000";
const answer = (over: Partial<Answer>): Answer => ({
  method: "GET",
  url: `${page}/`,
  headers: {},
  body: Buffer.from(""),
  ...over,
});
const json = (path: string, data: unknown, method = "GET") =>
  answer({ method, url: `${page}/api${path}`, body: Buffer.from(JSON.stringify(data)) });

describe("a locked text", () => {
  it.each([
    ["as it is", "<p>Marque-Été du rucher</p>"],
    ["in another case, without accents", "MARQUE-ETE DU RUCHER"],
    ["with other spaces", "marque-été\n  du\u00a0rucher"],
    ["escaped in JSON or JavaScript", String.raw`"Marque-\u00c9t\u00e9 du rucher"`],
    ["with an escaped line break", String.raw`"Marque-Été\ndu rucher"`],
    ["escaped in an address", encodeURIComponent("Marque-Été du rucher")],
    ["beside a broken escape", `100% ${encodeURIComponent("Marque-Été du rucher")}`],
    ["escaped in HTML", "Marque-&#201;t&#xE9; du&nbsp;rucher"],
  ])("is found %s", (_, text) => {
    expect(leaksIn("page", text, locked)).toEqual(["page shows hint 1"]);
  });

  it("is not found in another text, nor once it is unlocked", () => {
    expect(leaksIn("page", "Marque-Hiver du rucher", locked)).toEqual([]);
    expect(leaksIn("page", "Marque-Été du rucher", new Map())).toEqual([]);
  });

  it("is found in the body, the headers and the address of a response", () => {
    const text = "Marque-Été du rucher";
    expect(problemsOf(answer({ body: Buffer.from(text) }), locked)).toHaveLength(1);
    expect(problemsOf(answer({ headers: { etag: encodeURIComponent(text) } }), locked)).toHaveLength(1);
    expect(problemsOf(answer({ url: `${page}/?q=${encodeURIComponent(text)}` }), locked)).toHaveLength(1);
  });
});

describe("the headers of a response", () => {
  it("are those the test lists", () => {
    const headers = { "content-type": "application/json", "set-cookie": "boussole_session=abc; Path=/" };
    expect(problemsOf(answer({ headers }), locked)).toEqual([]);
  });

  it("another one is a problem, and so is another cookie", () => {
    expect(problemsOf(answer({ headers: { "x-correct": "1" } }), locked)).toEqual([
      "GET / has an unknown header: x-correct",
    ]);
    for (const cookie of ["correct=1", "boussole_session=abc; Path=/\ncorrect=1"])
      expect(problemsOf(answer({ headers: { "set-cookie": cookie } }), locked)).toEqual([
        "GET / sets an unknown cookie: correct",
      ]);
  });
});

describe("the fields of an API reply", () => {
  const question = { id: "q1", text: "?", options: ["a", "b"] };
  it("are those the test lists", () => {
    expect(problemsOf(json("/quizzes/n.a", { notion_id: "n.a", questions: [question] }), locked)).toEqual([]);
  });

  it("an extra one is a problem, wherever it is", () => {
    const leaky = { notion_id: "n.a", questions: [question, { ...question, correct: 1 }] };
    expect(problemsOf(json("/quizzes/n.a", leaky), locked)).toEqual([
      "GET /quizzes/n.a has an unknown field: questions[].correct",
    ]);
    expect(problemsOf(json("/me", { error: "unauthenticated", key: 1 }), locked)).toHaveLength(1);
  });

  it("a correction is accepted from a submission only", () => {
    const why = { id: "q1", result: "right", choice: 1, correct: 1, why: "x" };
    const correction = { notion_id: "n.a", questions: [why], score: 1, total: 1, mastered: true };
    expect(problemsOf(json("/quizzes/n.a/submissions", correction, "POST"), locked)).toEqual([]);
    expect(problemsOf(json("/quizzes/n.a", correction), locked)).not.toEqual([]);
  });

  it("a route the test does not know, or a reply that is not JSON, is a problem", () => {
    expect(problemsOf(json("/answers", {}), locked)).toEqual(["GET /answers is not a route the test knows"]);
    expect(problemsOf(answer({ url: `${page}/api/me`, body: Buffer.from("oops") }), locked)).toEqual([
      "GET /me did not answer in JSON",
    ]);
  });
});
