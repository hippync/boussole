import type { ExerciseView } from "@boussole/api-types";
import { type Ref } from "react";
import { TEXTS } from "../pages/exercise-texts.ts";
import { ignoreHeldKey } from "./held-key.ts";
import "./HintLadder.css";
import { Markdown } from "./Markdown.tsx";

const LEVELS = [1, 2, 3];

/**
 * The three places. The server decides what is unlocked; a locked place says nothing but its number. A hint is "used"
 * once a later one is unlocked: the gate climbs only after another real attempt that was wrong.
 */
export function HintLadder(props: {
  view: ExerciseView;
  waiting: boolean;
  /** After a right answer, or with no check left, nothing more can be unlocked. */
  closed: boolean;
  onAsk: () => void;
  /** The last unlocked place, to move the focus there. */
  lastHint: Ref<HTMLLIElement>;
  /** Leads to hint 3, which has a card of its own. */
  onOpenExample: () => void;
}) {
  const { hint_level, hints, checks_left, max_checks } = props.view;
  return (
    <aside className="card hint-ladder" aria-labelledby="hints-title">
      <h2 id="hints-title">{TEXTS.hints}</h2>
      {hint_level < LEVELS.length && !props.closed && <p>{TEXTS.hintsHelp}</p>}
      <ol aria-labelledby="hints-title">
        {LEVELS.map((level) => {
          if (level > hint_level)
            return (
              <li key={level}>
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <rect x="4" y="9" width="12" height="8" rx="2" stroke="currentColor" strokeWidth="1.6" />
                  <path d="M7 9V7a3 3 0 0 1 6 0v2" stroke="currentColor" strokeWidth="1.6" />
                </svg>
                <strong>{TEXTS.hint(level)}</strong>
                <span>{TEXTS.locked}</span>
              </li>
            );
          const body = hints.find((h) => h.level === level)?.body;
          return (
            <li
              key={level}
              className={level === hint_level ? "unlocked" : "used"}
              tabIndex={-1}
              ref={level === hint_level ? props.lastHint : undefined}
            >
              <div>
                <strong>{TEXTS.hint(level)}</strong>
                <span>{level === hint_level ? TEXTS.unlocked : TEXTS.used}</span>
              </div>
              {/* Missing when the ladder could not be read again: the reply then shows the hint. */}
              {body !== undefined &&
                (level === 3 ? (
                  <button onClick={props.onOpenExample}>{TEXTS.readExample}</button>
                ) : (
                  <Markdown text={body} />
                ))}
            </li>
          );
        })}
      </ol>
      {/* Later, the server would only repeat the hint already in the ladder. */}
      {hint_level === 0 && !props.closed && (
        <button aria-disabled={props.waiting} onKeyDown={ignoreHeldKey} onClick={props.onAsk}>
          {TEXTS.askHint}
        </button>
      )}
      <p className="checks">{TEXTS.checks(checks_left, max_checks)}</p>
    </aside>
  );
}
