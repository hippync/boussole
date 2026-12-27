import { describe, expect, it } from "vitest";
import { leaksIn } from "../src/leaks.ts";
import { HIDDEN, SECRETS } from "../src/course.ts";

/** Sentences, paragraphs and lines of code: what a leak could show alone. */
const pieces = (text: string) =>
  text
    .split(/(?<=[.!?:])\s+|\n+/)
    .map((piece) => piece.trim())
    .filter((piece) => /\p{L}/u.test(piece));

describe("the hidden texts of the invented course", () => {
  it.each(HIDDEN)("$name is found from any of its sentences", ({ name, text }) => {
    for (const piece of pieces(text))
      expect([piece, leaksIn("page", piece, SECRETS)]).toEqual([piece, [`page shows ${name}`]]);
  });

  it("are all there: 5 key values, 9 hints, 2 feedbacks and 6 explanations", () => {
    expect(HIDDEN).toHaveLength(22);
  });
});
