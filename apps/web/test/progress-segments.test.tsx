import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { ProgressSegments } from "../src/components/ProgressSegments.tsx";
import "./helpers.ts";

const html = (statuses?: Parameters<typeof ProgressSegments>[0]["statuses"]) =>
  render(<ProgressSegments current={2} total={3} label="Exercice 2 sur 3" {...(statuses && { statuses })} />)
    .container.innerHTML;
const PLAIN =
  '<div class="progress" role="img" aria-label="Exercice 2 sur 3"><span class=""></span><span class="current"></span><span class=""></span></div>';

it("without statuses, as for exercises: the place only", () => {
  expect(html()).toBe(PLAIN);
});

it("one status unknown: the place only", () => {
  expect(html(["mastered", undefined, "not_taken"])).toBe(PLAIN);
});

it("with statuses: a class per status, the current one as before, and the counts in the accessible name only", () => {
  expect(html(["mastered", "not_mastered", "not_taken"])).toBe(
    PLAIN.replace('<span class="">', '<span class="mastered">')
      .replace('<span class="">', '<span class="not_taken">')
      .replace(
        "Exercice 2 sur 3",
        "Exercice 2 sur 3. Maîtrisées\u00a0: 1 · À consolider\u00a0: 1 · Quiz à faire\u00a0: 1",
      ),
  );
});
