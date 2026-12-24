import type { AnswerVsExpected as Visual } from "@boussole/course-pack";
import { useId } from "react";
import { TEXTS } from "../pages/exercise-texts.ts";
import "./AnswerVsExpected.css";

const T = TEXTS.comparison;

/** The "Réponse vs attendu" template: one attempt, row by row. The server's data is shown as it is, never completed. */
export function AnswerVsExpected({ title, rows }: Pick<Visual, "title" | "rows">) {
  const titleId = useId();
  return (
    <div className="comparison">
      <h3 id={titleId}>{title}</h3>
      <ul aria-labelledby={titleId}>
        {rows.map((row, i) => (
          <li key={i} className={row.ok ? "" : "wrong"}>
            <div className="field">
              <strong>{row.field}</strong>
              <span className="status">
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path
                    d={row.ok ? "M4 10l4 4 8-9" : "M10 4v8M10 15.5v.5"}
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                </svg>
                {row.ok ? T.right : T.wrong}
              </span>
            </div>
            <dl>
              <div>
                <dt>{T.answer}</dt>
                <dd>{row.answer.trim() === "" ? T.empty : row.answer}</dd>
              </div>
              <div>
                <dt>{T.expected}</dt>
                <dd>{row.expected}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
      <p>{T.limits}</p>
      <p>{T.leaves}</p>
    </div>
  );
}
