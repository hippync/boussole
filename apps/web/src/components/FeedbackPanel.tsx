import type { AnswerVsExpected as Visual } from "@boussole/course-pack";
import { useEffect, useId, useRef } from "react";
import { AnswerVsExpected } from "./AnswerVsExpected.tsx";
import "./FeedbackPanel.css";
import { Markdown } from "./Markdown.tsx";

export type Tone = "ok" | "review" | "neutral";
const ICONS = {
  ok: "M4 10l4 4 8-9",
  review: "M4 10a6 6 0 1 1 2 4.5M4 10l-2-3M4 10l3-2",
  neutral: "M5 10h10",
};

/** The server's reply to a turn. Mounted anew for each one: it takes the focus, so a screen reader reads it. */
export function FeedbackPanel(props: {
  tone: Tone;
  title: string;
  text: string;
  note: string | null;
  /** About the same attempt as the text, so it comes and goes with it. */
  visual: Visual | null;
  /** Leads to the hint in the ladder. */
  hint: { label: string; onOpen: () => void } | null;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  // An attempt and a question can each have their panel on the page.
  const id = useId();
  useEffect(() => title.current?.focus(), []);
  return (
    <section className={`feedback ${props.tone}`} aria-labelledby={id}>
      <h2 id={id} ref={title} tabIndex={-1}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d={ICONS[props.tone]} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        {props.title}
      </h2>
      <Markdown text={props.text} />
      {props.visual && <AnswerVsExpected title={props.visual.title} rows={props.visual.rows} />}
      {props.note && <p>{props.note}</p>}
      {props.hint && <button onClick={props.hint.onOpen}>{props.hint.label}</button>}
    </section>
  );
}
