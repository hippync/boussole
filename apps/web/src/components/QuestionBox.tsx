import { type Ref, useRef, useState } from "react";
import { TEXTS } from "../pages/exercise-texts.ts";
import { FeedbackPanel } from "./FeedbackPanel.tsx";
import { ignoreHeldKey } from "./held-key.ts";
import "./QuestionBox.css";

/** The second press of a double click, or a second tap, lands on the card that has just opened. */
const OPENING_MS = 1000;

/** A question and its reply. */
export interface Asked {
  /** Another number, another panel: it takes the focus. */
  turn: number;
  question: string;
  title: string;
  text: string;
  note: string | null;
  /** The label of the button to the hint, when the reply ended with it. */
  hint: string | null;
}

/** A question about the exercise, in a card of its own so it is not taken for the attempt. Not a chat: one reply shows. */
export function QuestionBox(props: {
  text: string;
  field: Ref<HTMLTextAreaElement>;
  onChange: (text: string) => void;
  /** The attempt box can still send. */
  canAttempt: boolean;
  /** This question is on its way. */
  asking: boolean;
  /** Any turn is under way. */
  waiting: boolean;
  resting: boolean;
  error: string | null;
  asked: Asked | null;
  onSubmit: () => void;
  onOpenHint: () => void;
}) {
  const { asked } = props;
  const [open, setOpen] = useState(false);
  const openedAt = useRef(0);
  if (!open)
    return (
      <button
        className="ask-question"
        onClick={() => {
          openedAt.current = Date.now();
          setOpen(true);
        }}
      >
        {TEXTS.ask}
      </button>
    );
  return (
    <section
      className="card question-box"
      aria-labelledby="question-title"
      // Keeps the focus in the box; a click still works.
      onMouseDown={(e) => {
        if (Date.now() - openedAt.current < OPENING_MS) e.preventDefault();
      }}
    >
      <h2 id="question-title">{TEXTS.ask}</h2>
      <label htmlFor="question">{TEXTS.question}</label>
      <textarea
        id="question"
        ref={props.field}
        autoFocus
        rows={3}
        value={props.text}
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={ignoreHeldKey}
        readOnly={props.waiting}
        aria-describedby="question-help"
      />
      <p id="question-help">
        {TEXTS.questionHelp}
        {props.canAttempt && ` ${TEXTS.toCheck}`}
      </p>
      <button
        aria-disabled={props.waiting || props.resting}
        onKeyDown={ignoreHeldKey}
        onClick={props.onSubmit}
      >
        {TEXTS.sendQuestion}
      </button>
      <p role="status">{props.asking && TEXTS.waiting.messages}</p>
      {props.error && (
        <p role="alert" className="warn">
          {props.error}
        </p>
      )}
      {asked && (
        <>
          <h3>{TEXTS.question}</h3>
          <blockquote>{asked.question}</blockquote>
          <FeedbackPanel
            key={asked.turn}
            tone="neutral"
            title={asked.title}
            text={asked.text}
            visual={null}
            note={asked.note}
            hint={asked.hint === null ? null : { label: asked.hint, onOpen: props.onOpenHint }}
          />
        </>
      )}
    </section>
  );
}
