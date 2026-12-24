import { TEXTS } from "../pages/exercise-texts.ts";
import "./AttemptBox.css";
import { ignoreHeldKey } from "./held-key.ts";

/** Where the student writes. Enter makes a new line and Tab leaves: only the button sends. */
export function AttemptBox(props: {
  text: string;
  onChange: (text: string) => void;
  waiting: boolean;
  /** Just after a reply: the text can be changed, not sent yet. */
  resting: boolean;
  /** No check left: the text can still be copied, and nothing can be sent. */
  closed: boolean;
  help: string;
  onSubmit: () => void;
}) {
  return (
    <div className="attempt-box">
      <label htmlFor="attempt">{TEXTS.attempt}</label>
      <textarea
        id="attempt"
        rows={5}
        value={props.text}
        onChange={(e) => props.onChange(e.target.value)}
        readOnly={props.waiting || props.closed}
        aria-describedby={props.closed ? undefined : "attempt-help"}
        spellCheck={false}
        autoCapitalize="off"
      />
      {!props.closed && <p id="attempt-help">{props.help}</p>}
      {!props.closed && (
        <button
          className="primary"
          aria-disabled={props.waiting || props.resting}
          onKeyDown={ignoreHeldKey}
          onClick={props.onSubmit}
        >
          {TEXTS.submit}
        </button>
      )}
    </div>
  );
}
