import type { Ref } from "react";
import { TEXTS } from "../pages/exercise-texts.ts";
import { Markdown } from "./Markdown.tsx";

/** Hint 3: a variant of the exercise, worked out. In a card of its own, so it is not taken for the student's exercise. */
export function WorkedExample({ body, card }: { body: string; card: Ref<HTMLElement> }) {
  return (
    <section className="card worked-example" aria-labelledby="example-title" tabIndex={-1} ref={card}>
      <h2 id="example-title">{TEXTS.example}</h2>
      <p>{TEXTS.exampleHelp}</p>
      <Markdown text={body} />
    </section>
  );
}
