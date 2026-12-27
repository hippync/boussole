import type { QuizCorrection, QuizQuestionView } from "@boussole/api-types";
import { useEffect, useId, useRef } from "react";
import { TEXTS } from "../pages/quiz-texts.ts";
import "./MasteryQuiz.css";

/** The questions to answer. « Je ne sais pas » is one of the choices, set apart from the options. */
export function Questions(props: {
  questions: QuizQuestionView[];
  choices: ReadonlyMap<string, number | null>;
  onChoose: (questionId: string, choice: number | null) => void;
  /** Positions of the questions to mark as still without an answer. */
  marked: number[];
  frozen: boolean;
  /** Just after the questions appear: a pointer cannot choose yet. */
  resting: boolean;
}) {
  const id = useId();
  return props.questions.map((q, i) => {
    const marked = props.marked.includes(i);
    const choice = (value: number | null, label: string) => (
      <label key={value} className={value === null ? "choice apart" : "choice"}>
        <input
          type="radio"
          name={`${id}${q.id}`}
          checked={props.choices.get(q.id) === value}
          aria-disabled={props.resting}
          onChange={() => props.onChoose(q.id, value)}
        />
        <span>{label}</span>
      </label>
    );
    return (
      <fieldset
        key={q.id}
        className="card question"
        disabled={props.frozen}
        aria-describedby={marked ? `${id}${q.id}-missing` : undefined}
      >
        <legend>
          <span className="number">{TEXTS.question(i + 1, props.questions.length)}</span>{" "}
          <span className="text">{q.text}</span>
        </legend>
        {q.options.map((option, value) => choice(value, option))}
        {choice(null, TEXTS.dontKnow)}
        {marked && (
          <p id={`${id}${q.id}-missing`} className="missing">
            {TEXTS.answerThis}
          </p>
        )}
      </fieldset>
    );
  });
}

const ICONS = {
  right: "M4 10l4 4 8-9",
  wrong: "M4 10a6 6 0 1 1 2 4.5M4 10l-2-3M4 10l3-2",
  unknown: "M5 10h10",
};

/** The server's correction: the score, which takes the focus, then each question with its answer. */
export function Correction(props: {
  questions: QuizQuestionView[];
  correction: QuizCorrection;
  last: boolean;
}) {
  const { questions, correction } = props;
  const id = useId();
  const score = useRef<HTMLHeadingElement>(null);
  useEffect(() => score.current?.focus(), []);
  return (
    <>
      <section
        className={correction.mastered ? "result right" : "result wrong"}
        aria-labelledby={`${id}score`}
      >
        <h2 id={`${id}score`} ref={score} tabIndex={-1}>
          {TEXTS.score(correction.score, correction.total)}
        </h2>
        <p>{TEXTS.advice(correction.mastered, props.last)}</p>
      </section>
      {questions.map((q, i) => {
        const graded = correction.questions.find((c) => c.id === q.id);
        if (!graded) return null;
        return (
          <section key={q.id} className="card question" aria-labelledby={`${id}${q.id}`}>
            <h2 id={`${id}${q.id}`}>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d={ICONS[graded.result]}
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <span>
                {TEXTS.question(i + 1, questions.length)} : {TEXTS.verdict[graded.result]}
              </span>
            </h2>
            <p className="text">{q.text}</p>
            <ul>
              {q.options.map((option, value) => (
                <li
                  key={value}
                  className={
                    value === graded.correct ? "right" : value === graded.choice ? "wrong" : undefined
                  }
                >
                  <span>{option}</span>
                  {value === graded.choice && <strong>{TEXTS.yours}</strong>}
                  {value === graded.correct && <strong>{TEXTS.correct}</strong>}
                </li>
              ))}
            </ul>
            <p className={`why ${graded.result}`}>{graded.why}</p>
          </section>
        );
      })}
    </>
  );
}
