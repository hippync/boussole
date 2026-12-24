import type { NotionVisual } from "@boussole/course-pack";
import { useId, useState } from "react";
import "./StepStack.css";

type Props = Pick<Extract<NotionVisual, { template: "step_stack" }>, "title" | "steps">;

/** The "Pile pas à pas" template: one complete stack per step, forward and back. */
export function StepStack({ title, steps }: Props) {
  const [current, setCurrent] = useState(0);
  const titleId = useId();
  const last = steps.length - 1;
  // Every step is laid out in the same place and only one is visible, so the height is that of the tallest and the
  // buttons never move.
  const hidden = (i: number) => (i === current ? {} : { className: "hidden-step", "aria-hidden": true });
  return (
    <section className="card step-stack" aria-labelledby={titleId}>
      <div className="step-head">
        <h2 id={titleId}>{title}</h2>
        <span className="pill" role="status">
          Étape {current + 1} sur {steps.length}
        </span>
      </div>
      <div className="step-frames">
        {steps.map(({ stack }, i) => (
          <ol key={i} {...hidden(i)}>
            {stack.map((item, j) => (
              <li key={j} className={item.tone}>
                <span className="tag">{item.tag}</span>
                <span className="text">{item.text}</span>
                {item.tone === "accent" && <span className="sr-only"> (élément clé)</span>}
              </li>
            ))}
          </ol>
        ))}
      </div>
      <div className="step-frames caption">
        {steps.map(({ caption }, i) => (
          <p key={i} className="hidden-step" aria-hidden="true">
            {caption}
          </p>
        ))}
        {/* One element whose text changes: that is what a screen reader announces. */}
        <p role="status">{steps[current]?.caption}</p>
      </div>
      {/* Not `disabled` at the ends: the button would lose the focus. */}
      <div className="step-buttons">
        <button aria-disabled={current === 0} onClick={() => setCurrent(Math.max(0, current - 1))}>
          ← Précédent
        </button>
        <button
          className="primary"
          aria-disabled={current === last}
          onClick={() => setCurrent(Math.min(last, current + 1))}
        >
          Suivant →
        </button>
      </div>
    </section>
  );
}
