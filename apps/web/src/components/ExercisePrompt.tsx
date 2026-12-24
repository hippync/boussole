import { Markdown } from "./Markdown.tsx";

export function ExercisePrompt({ statement }: { statement: string }) {
  return (
    <section className="card exercise-prompt">
      <Markdown text={statement} />
    </section>
  );
}
