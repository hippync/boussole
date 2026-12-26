import type { ExerciseView, NotionView, TutorReply } from "@boussole/api-types";
import { AnswerVsExpected } from "@boussole/course-pack";
import { useContext, useEffect, useRef, useState } from "react";
import { UNREACHABLE } from "../api.ts";
import { AppHeader } from "../components/AppHeader.tsx";
import { AttemptBox } from "../components/AttemptBox.tsx";
import { ExercisePrompt } from "../components/ExercisePrompt.tsx";
import { FeedbackPanel, type Tone } from "../components/FeedbackPanel.tsx";
import { HintLadder } from "../components/HintLadder.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import { ProgressSegments } from "../components/ProgressSegments.tsx";
import { type Asked, QuestionBox } from "../components/QuestionBox.tsx";
import { WorkedExample } from "../components/WorkedExample.tsx";
import { readDraft, writeDraft } from "../drafts.ts";
import { useLoad, Waiting } from "../load.tsx";
import { Link } from "../router.tsx";
import { ApiContext, UserContext } from "../session.ts";
import "./Exercise.css";
import { type Action, TEXTS, turnError } from "./exercise-texts.ts";
import { NotFound } from "./NotFound.tsx";

/** The ladder is read again after each turn; the reply is not held back longer than this. */
const LADDER_LIMIT_MS = 3000;
/** After a reply, the buttons rest: the second click of a double click must not use another check. */
const REST_MS = 1000;
const TONES = { correct: "ok", wrong: "review", not_checked: "neutral" } as const;

interface Said {
  tone: Tone;
  title: string;
  text: string;
  /** The server's own text already says that no check is left. */
  refusal: boolean;
  /** The label of the link to the hint, when the reply came with one the ladder shows. */
  hint: string | null;
  visual: AnswerVsExpected | null;
}

/** GET /exercises/:id, or a turn's route below it. */
const pathOf = (id: string) => `/exercises/${encodeURIComponent(id)}` as const;

/** An exercise: attempt, feedback and hint ladder. Level, checks and verdict all come from the server (ADR 0005). */
export function Exercise({ id }: { id: string }) {
  const exercise = useLoad<ExerciseView>(pathOf(id));
  if (exercise.error === "unknown_exercise") return <NotFound />;
  if (!exercise.data)
    return (
      <>
        <AppHeader mode={TEXTS.mode} practice />
        <main className="page">
          <Waiting loads={[exercise]} />
        </main>
      </>
    );
  return <Loaded read={exercise.data} />;
}

/** `read`: the exercise as last loaded, again after signing in. */
function Loaded({ read }: { read: ExerciseView }) {
  const { id } = read;
  const api = useContext(ApiContext);
  const userId = useContext(UserContext);
  const path = pathOf(id);
  const [view, setView] = useState(read);
  useEffect(() => setView(read), [read]);
  const siblings =
    useLoad<NotionView>(`/notions/${encodeURIComponent(read.notion.id)}`).data?.exercises ?? [];
  const [text, setText] = useState(() => readDraft(userId, id));
  /** The right answer, once given: the box is closed until the page is opened again. */
  const [solved, setSolved] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<Action | null>(null);
  /** Of an attempt or a hint request: it may say to look at the checks left, so a question leaves it there. */
  const [error, setError] = useState<string | null>(null);
  const [questionError, setQuestionError] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  /** Counts the replies: each one gets a panel of its own. */
  const [turns, setTurns] = useState(0);
  /** Not saved in the tab, unlike the attempt. */
  const [question, setQuestion] = useState("");
  /** The last question that got a reply. */
  const [asked, setAsked] = useState<Asked | null>(null);
  const questionField = useRef<HTMLTextAreaElement>(null);
  const [resting, setResting] = useState(false);
  /** Set at once, before the button is drawn again, and until the rest is over. */
  const sending = useRef(false);
  const lastHint = useRef<HTMLLIElement>(null);
  const exampleTitle = useRef<HTMLHeadingElement>(null);
  const [goToHint, setGoToHint] = useState(false);

  useEffect(() => {
    if (!goToHint) return;
    (exampleTitle.current ?? lastHint.current)?.focus();
    setGoToHint(false);
  }, [goToHint]);

  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => {
      sending.current = false;
      setResting(false);
    }, REST_MS);
    return () => clearTimeout(timer);
  }, [resting]);

  const send = async (action: Action) => {
    if (sending.current) return;
    if (action === "messages" && question.trim() === "") {
      setQuestionError(TEXTS.noQuestion);
      questionField.current?.focus();
      return;
    }
    sending.current = true;
    setWaiting(action);
    setQuestionError(null);
    if (action !== "messages") setError(null);
    const body = { attempts: { text }, hints: {}, messages: { text: question } }[action];
    const turn = await api<TutorReply>(`${path}/${action}`, body);
    // An attempt whose answer was lost may still have used a check. A question changes neither checks nor hints.
    const again =
      action !== "messages" && (turn.ok || turn.error === UNREACHABLE)
        ? await api<ExerciseView>(path, undefined, LADDER_LIMIT_MS)
        : null;
    if (again?.ok) setView(again.data);
    if (turn.ok && action === "messages") {
      setAsked({ turn: (asked?.turn ?? 0) + 1, question, ...whatWasAnswered(turn.data, view) });
      setQuestion("");
    } else if (turn.ok) {
      const { hint_level, checks_left } = turn.data;
      if (!again?.ok) setView({ ...view, hint_level, checks_left: checks_left ?? view.checks_left });
      if (action === "hints" && hint_level > 0 && again?.ok) {
        setSaid(null);
        setGoToHint(true);
      } else {
        setSaid(whatWasSaid(turn.data, view, again?.ok ? again.data : null));
        setTurns((n) => n + 1);
        if (turn.data.answer_check === "correct") {
          setSolved(text);
          // The student may have left, come back and written something else meanwhile.
          if (readDraft(userId, id) === text) writeDraft(userId, id, "");
        }
      }
    } else if (turn.error !== "unauthenticated")
      (action === "messages" ? setQuestionError : setError)(turnError(turn.error, action));
    setWaiting(null);
    setResting(true);
  };

  const example = view.hints.find((h) => h.level === 3)?.body;
  const noChecks = view.checks_left === 0;
  const at = siblings.indexOf(id);
  const place = at < 0 ? null : TEXTS.position(at + 1, siblings.length);
  const previous = siblings[at - 1];
  const next = at < 0 ? undefined : siblings[at + 1];
  return (
    <>
      <AppHeader mode={TEXTS.mode} practice>
        {place && <ProgressSegments current={at + 1} total={siblings.length} label={place} />}
      </AppHeader>
      <main className="exercise">
        <div>
          <div className="exercise-title">
            {place && <p className="place">{place}</p>}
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
              visual={said.visual}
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
                  resting={resting}
                  closed={noChecks}
                  onSubmit={() => void send("attempts")}
                />
              )}
            </>
          )}
          <p role="status">{waiting && waiting !== "messages" && TEXTS.waiting[waiting]}</p>
          {error && (
            <p role="alert" className="warn">
              {error}
            </p>
          )}
          <QuestionBox
            text={question}
            field={questionField}
            onChange={setQuestion}
            canAttempt={solved === null && !noChecks}
            asking={waiting === "messages"}
            waiting={waiting !== null}
            resting={resting}
            error={questionError}
            asked={asked}
            onSubmit={() => void send("messages")}
            onOpenHint={() => setGoToHint(true)}
          />
          {example !== undefined && <WorkedExample body={example} title={exampleTitle} />}
          <nav>
            <Link to={`/notions/${encodeURIComponent(view.notion.id)}`}>{TEXTS.notion}</Link>
            {previous && <Link to={`/exercices/${encodeURIComponent(previous)}`}>{TEXTS.previous}</Link>}
            {next && <Link to={`/exercices/${encodeURIComponent(next)}`}>{TEXTS.next}</Link>}
            {at >= 0 && !next && (
              <Link to={`/notions/${encodeURIComponent(view.notion.id)}/quiz`}>{TEXTS.quiz}</Link>
            )}
          </nav>
        </div>
        <HintLadder
          view={view}
          waiting={waiting !== null || resting}
          closed={solved !== null || noChecks}
          onAsk={() => void send("hints")}
          lastHint={lastHint}
          onOpenExample={() => setGoToHint(true)}
        />
      </main>
    </>
  );
}

/** The reply without the hint it ends with; null when it does not end with that hint. */
function withoutHint(reply: string, hint: string | undefined): string | null {
  return hint !== undefined && reply.endsWith(hint) ? reply.slice(0, -hint.length).trimEnd() : null;
}

/** The server may match a question to another exercise: its level, its checks and its hint are then that one's. */
function whatWasAnswered(reply: TutorReply, view: ExerciseView): Omit<Asked, "turn" | "question"> {
  const other = reply.exercise_id !== view.id ? reply.exercise_id : null;
  const hint = other === null ? view.hints.at(-1) : undefined;
  // A refusal is one paragraph about no exercise, except the hourly limit: a hint or a guiding question follows it.
  const general = reply.refusal && !reply.reply.includes("\n\n");
  const cut = withoutHint(reply.reply, hint?.body);
  return {
    title: reply.refusal ? TEXTS.refused : TEXTS.answer,
    text: cut === null ? reply.reply : cut || TEXTS.onlyHint,
    note: other === null || general ? null : TEXTS.otherExercise(other),
    hint: cut === null || !hint ? null : TEXTS.sameHint(hint.level),
  };
}

/** `after` is the ladder read since, null when that failed: the reply then keeps a hint that `before` does not show. */
function whatWasSaid(reply: TutorReply, before: ExerciseView, after: ExerciseView | null): Said {
  const { answer_check, hint_level } = reply;
  // The server ends its reply with the current hint, which the ladder already shows.
  const cut = withoutHint(reply.reply, (after ?? before).hints.at(-1)?.body);
  return {
    refusal: reply.refusal,
    tone: answer_check ? TONES[answer_check] : "neutral",
    title: answer_check
      ? TEXTS.verdict[answer_check]
      : hint_level > 0
        ? TEXTS.hint(hint_level)
        : TEXTS.tooEarly,
    text: cut ?? reply.reply,
    hint:
      cut !== null
        ? hint_level > before.hint_level
          ? TEXTS.newHint(hint_level)
          : TEXTS.sameHint(hint_level)
        : null,
    // Any other template, or data that is not valid, leaves no trace: the reply stands alone.
    visual: AnswerVsExpected.safeParse(reply.visual).data ?? null,
  };
}
