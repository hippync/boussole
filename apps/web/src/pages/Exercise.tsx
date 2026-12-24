import type { ExerciseView, NotionView, TutorReply } from "@boussole/api-types";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { errorMessage, UNREACHABLE } from "../api.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { AttemptBox } from "../components/AttemptBox.tsx";
import { ExercisePrompt } from "../components/ExercisePrompt.tsx";
import { FeedbackPanel, type Tone } from "../components/FeedbackPanel.tsx";
import { HintLadder } from "../components/HintLadder.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import { ProgressSegments } from "../components/ProgressSegments.tsx";
import { readDraft, writeDraft } from "../drafts.ts";
import { Link } from "../router.tsx";
import { ApiContext, UserContext } from "../session.ts";
import "./Exercise.css";
import { TEXTS, turnError } from "./exercise-texts.ts";
import { NotFound } from "./NotFound.tsx";

/** The ladder is read again after each turn; the reply is not held back longer than this. */
const LADDER_LIMIT_MS = 3000;
const TONES = { correct: "ok", wrong: "review", not_checked: "neutral" } as const;

interface Said {
  tone: Tone;
  title: string;
  text: string;
  /** The server's own text already says that no check is left. */
  refusal: boolean;
  /** The label of the link to the hint, when the reply came with one the ladder shows. */
  hint: string | null;
}

/** An exercise: attempt, feedback and hint ladder. Level, checks and verdict all come from the server (ADR 0005). */
export function Exercise({ id }: { id: string }) {
  const api = useContext(ApiContext);
  const userId = useContext(UserContext);
  const path = `/exercises/${encodeURIComponent(id)}` as const;
  const [view, setView] = useState<ExerciseView | null>(null);
  const [unread, setUnread] = useState<string | null>(null);
  const [siblings, setSiblings] = useState<string[]>([]);
  const [text, setText] = useState(() => readDraft(userId, id));
  /** The right answer, once given: the box is closed until the page is opened again. */
  const [solved, setSolved] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<"attempts" | "hints" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  /** Counts the replies: each one gets a panel of its own. */
  const [turns, setTurns] = useState(0);
  /** Set at once, before the button is drawn again: a double click sends one turn. */
  const sending = useRef(false);
  const lastHint = useRef<HTMLLIElement>(null);
  const [goToHint, setGoToHint] = useState(false);

  const read = useCallback(async () => {
    setUnread(null);
    const result = await api<ExerciseView>(path);
    if (!result.ok) return setUnread(result.error);
    setView(result.data);
    const notion = await api<NotionView>(`/notions/${encodeURIComponent(result.data.notion.id)}`);
    if (notion.ok) setSiblings(notion.data.exercises);
  }, [api, path]);
  useEffect(() => void read(), [read]);

  useEffect(() => {
    if (!goToHint) return;
    lastHint.current?.focus();
    setGoToHint(false);
  }, [goToHint]);

  if (unread === "unknown_exercise") return <NotFound />;
  if (!view)
    return (
      <>
        <AppHeader mode={TEXTS.mode} practice />
        <main className="page">
          {unread === null ? (
            <p>{TEXTS.loading}</p>
          ) : (
            <>
              <p role="alert">{errorMessage(unread)}</p>
              <button className="primary" onClick={() => void read()}>
                {TEXTS.retry}
              </button>
            </>
          )}
        </main>
      </>
    );

  const send = async (action: "attempts" | "hints") => {
    if (sending.current) return;
    sending.current = true;
    setWaiting(action);
    setError(null);
    const turn = await api<TutorReply>(`${path}/${action}`, action === "attempts" ? { text } : {});
    // An attempt whose answer was lost may still have used a check.
    const again =
      turn.ok || turn.error === UNREACHABLE
        ? await api<ExerciseView>(path, undefined, LADDER_LIMIT_MS)
        : null;
    if (again?.ok) setView(again.data);
    if (turn.ok) {
      const { hint_level, checks_left } = turn.data;
      if (!again?.ok) setView({ ...view, hint_level, checks_left: checks_left ?? view.checks_left });
      if (action === "hints" && hint_level > 0) {
        setSaid(null);
        setGoToHint(true);
      } else {
        setSaid(whatWasSaid(turn.data, view, again?.ok ? again.data : null));
        setTurns((n) => n + 1);
        if (turn.data.answer_check === "correct") {
          setSolved(text);
          writeDraft(userId, id, "");
        }
      }
    } else if (turn.error !== "unauthenticated") setError(turnError(turn.error, action));
    setWaiting(null);
    sending.current = false;
  };

  const noChecks = view.checks_left === 0;
  const at = siblings.indexOf(id);
  const previous = siblings[at - 1];
  const next = at < 0 ? undefined : siblings[at + 1];
  return (
    <>
      <AppHeader mode={TEXTS.mode} practice />
      <main className="exercise">
        <div>
          <div className="exercise-title">
            {at >= 0 && (
              <ProgressSegments
                current={at + 1}
                total={siblings.length}
                label={TEXTS.position(at + 1, siblings.length)}
              />
            )}
            <PageTitle>{TEXTS.title(id)}</PageTitle>
            <p>{view.notion.title}</p>
          </div>
          <ExercisePrompt statement={view.statement} />
          {said && (
            <FeedbackPanel
              key={turns}
              tone={said.tone}
              title={said.title}
              text={said.text}
              note={solved === null ? null : TEXTS.rightAnswer}
              hint={said.hint === null ? null : { label: said.hint, onOpen: () => setGoToHint(true) }}
            />
          )}
          {solved !== null ? (
            <section className="attempt-box">
              <h2>{TEXTS.attempt}</h2>
              <pre>{solved}</pre>
            </section>
          ) : (
            <>
              {noChecks && !said?.refusal && <p className="warn">{TEXTS.noChecks}</p>}
              {(!noChecks || text !== "") && (
                <AttemptBox
                  text={text}
                  onChange={(typed) => {
                    setText(typed);
                    writeDraft(userId, id, typed);
                  }}
                  help={turns === 0 ? TEXTS.firstAttempt : TEXTS.nextAttempt}
                  waiting={waiting !== null}
                  closed={noChecks}
                  onSubmit={() => void send("attempts")}
                />
              )}
            </>
          )}
          <p role="status">{waiting && TEXTS.waiting[waiting]}</p>
          {error && (
            <p role="alert" className="warn">
              {error}
            </p>
          )}
          <nav>
            <Link to={`/notions/${encodeURIComponent(view.notion.id)}`}>{TEXTS.notion}</Link>
            {previous && <Link to={`/exercices/${encodeURIComponent(previous)}`}>{TEXTS.previous}</Link>}
            {next && <Link to={`/exercices/${encodeURIComponent(next)}`}>{TEXTS.next}</Link>}
          </nav>
        </div>
        <HintLadder
          view={view}
          waiting={waiting !== null}
          closed={solved !== null || noChecks}
          onAsk={() => void send("hints")}
          lastHint={lastHint}
        />
      </main>
    </>
  );
}

/** `after` is the ladder read since, null when that failed: the reply then keeps its hint. */
function whatWasSaid(reply: TutorReply, before: ExerciseView, after: ExerciseView | null): Said {
  const { answer_check, hint_level } = reply;
  // The server ends its reply with the current hint, which the ladder already shows.
  const body = after?.hints.at(-1)?.body;
  const withHint = body !== undefined && reply.reply.endsWith(body);
  return {
    refusal: reply.refusal,
    tone: answer_check ? TONES[answer_check] : "neutral",
    title: answer_check ? TEXTS.verdict[answer_check] : TEXTS.tooEarly,
    text: withHint ? reply.reply.slice(0, -body.length).trimEnd() : reply.reply,
    hint: withHint
      ? hint_level > before.hint_level
        ? TEXTS.newHint(hint_level)
        : TEXTS.sameHint(hint_level)
      : null,
  };
}
