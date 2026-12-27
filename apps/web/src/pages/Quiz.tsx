import type {
  CourseView,
  QuizCorrection,
  QuizQuestionView,
  QuizSubmission,
  QuizView,
} from "@boussole/api-types";
import { useContext, useEffect, useRef, useState } from "react";
import { AppHeader } from "../components/AppHeader.tsx";
import { ignoreHeldKey } from "../components/held-key.ts";
import { Correction, Questions } from "../components/MasteryQuiz.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import { ProgressSegments } from "../components/ProgressSegments.tsx";
import { useQuizStatuses } from "../quiz-status.ts";
import { useLoad, Waiting } from "../load.tsx";
import { Link } from "../router.tsx";
import { ApiContext } from "../session.ts";
import { NotFound } from "./NotFound.tsx";
import "./Quiz.css";
import { submitError, TEXTS } from "./quiz-texts.ts";

/** The second click of a double click must not send again, leave the correction or choose an option of a new quiz. */
const REST_MS = 1000;

const quizPath = (id: string) => `/quizzes/${encodeURIComponent(id)}` as const;
const notionPage = (id: string) => `/notions/${encodeURIComponent(id)}` as const;

/** The mastery quiz of a notion. Graded by the server only: the page has no correct option before the reply. */
export function Quiz({ id }: { id: string }) {
  const course = useLoad<CourseView>("/course");
  const quiz = useLoad<QuizView>(quizPath(id));
  const { of } = useQuizStatuses();
  /** From the last correction on this page: newer than the statuses read when it opened. */
  const [mastered, setMastered] = useState<boolean | null>(null);
  const at = course.data?.notions.findIndex((n) => n.id === id);
  if (at === -1)
    return <NotFound title="Notion introuvable" text="Cette notion ne fait pas partie de ton cours." />;
  // The server gives the same answer for a notion without a quiz and for an unknown one: the course tells them apart.
  const none = !quiz.data && quiz.error === "unknown_notion";
  if (!course.data || at === undefined || (!quiz.data && !none))
    return (
      <>
        <AppHeader mode={TEXTS.mode} />
        <main className="page">
          <Waiting loads={none ? [course] : [quiz, course]} />
        </main>
      </>
    );
  const { title, notions } = course.data;
  const statuses = notions.map((n) => {
    const read = of(n.id);
    if (n.id !== id || mastered === null || !read) return read;
    return mastered ? "mastered" : "not_mastered";
  });
  return (
    <>
      <AppHeader course={title} mode={TEXTS.mode}>
        <ProgressSegments
          current={at + 1}
          total={notions.length}
          label={TEXTS.position(at + 1, notions.length)}
          statuses={statuses}
        />
      </AppHeader>
      {quiz.data ? (
        <Loaded course={course.data} at={at} read={quiz.data} onGraded={setMastered} />
      ) : (
        <main className="page">
          <PageTitle>{TEXTS.none.title}</PageTitle>
          <p>{TEXTS.none.text}</p>
          <p>
            <Link to={notionPage(id)} className="back-home">
              {TEXTS.notion}
            </Link>
          </p>
        </main>
      )}
    </>
  );
}

/** `read`: the quiz as last loaded, again after signing in. */
function Loaded(props: {
  course: CourseView;
  at: number;
  read: QuizView;
  onGraded: (mastered: boolean) => void;
}) {
  const { read } = props;
  const [quiz, setQuiz] = useState(read);
  useEffect(() => setQuiz(read), [read]);
  /** Taking the quiz again starts afresh, from the title. */
  const [round, setRound] = useState(0);
  return (
    <Taking
      key={round}
      course={props.course}
      at={props.at}
      quiz={quiz}
      onGraded={props.onGraded}
      onChanged={setQuiz}
      onAgain={() => setRound(round + 1)}
    />
  );
}

function Taking(props: {
  course: CourseView;
  at: number;
  quiz: QuizView;
  onGraded: (mastered: boolean) => void;
  onChanged: (quiz: QuizView) => void;
  onAgain: () => void;
}) {
  const { course, at, quiz } = props;
  const { questions } = quiz;
  const path = quizPath(quiz.notion_id);
  const api = useContext(ApiContext);
  /** By question ID; null is « Je ne sais pas », and a question without an answer is absent. */
  const [choices, setChoices] = useState<ReadonlyMap<string, number | null>>(new Map());
  /** The student tried to submit too early: the questions without an answer are marked. */
  const [refused, setRefused] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [resting, setResting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);
  /** Just after the questions appear: a pointer cannot choose yet, the keyboard can. */
  const [opening, setOpening] = useState(true);
  /** The questions as they were sent, with their correction. */
  const [done, setDone] = useState<{ questions: QuizQuestionView[]; correction: QuizCorrection } | null>(
    null,
  );
  /** Set at once, before the button is drawn again, and until the rest is over. */
  const sending = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (changed) notice.current?.focus();
  }, [changed]);

  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => {
      sending.current = false;
      setResting(false);
    }, REST_MS);
    return () => clearTimeout(timer);
  }, [resting]);

  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => setOpening(false), REST_MS);
    return () => clearTimeout(timer);
  }, [opening]);

  /** The choices are positions in the old questions: none is kept. */
  const startAfresh = () => {
    setChoices(new Map());
    setRefused(false);
    setError(null);
    setChanged(true);
    setOpening(true);
  };

  /** The quiz is read again after signing in: it may have changed meanwhile. */
  const content = JSON.stringify(questions);
  const shown = useRef(content);
  useEffect(() => {
    if (shown.current === content) return;
    shown.current = content;
    startAfresh();
  }, [content]);

  const missing = questions.flatMap((q, i) => (choices.has(q.id) ? [] : [i]));

  const submit = async () => {
    if (sending.current) return;
    const [first] = missing;
    if (first !== undefined) {
      setRefused(true);
      list.current?.querySelectorAll("fieldset")[first]?.querySelector("input")?.focus();
      return;
    }
    sending.current = true;
    setWaiting(true);
    setError(null);
    setChanged(false);
    const answers = questions.map((q) => ({ question_id: q.id, choice: choices.get(q.id) ?? null }));
    const reply = await api<QuizCorrection>(`${path}/submissions`, { answers } satisfies QuizSubmission);
    if (reply.ok) {
      setDone({ questions, correction: reply.data });
      props.onGraded(reply.data.mastered);
    } else if (reply.error === "invalid_answers") {
      const again = await api<QuizView>(path);
      if (again.ok) {
        props.onChanged(again.data);
        startAfresh();
      } else if (again.error !== "unauthenticated") setError(TEXTS.changedNotLoaded);
    } else if (reply.error !== "unauthenticated") setError(submitError(reply.error));
    setWaiting(false);
    setResting(true);
  };

  const notion = course.notions[at];
  const head = (
    <div className="head">
      <p className="place">{TEXTS.place(at + 1, questions.length)}</p>
      <PageTitle>{TEXTS.title(notion?.title ?? "")}</PageTitle>
    </div>
  );
  if (done)
    return (
      <main
        className="page quiz"
        onClickCapture={(e) => {
          if (!resting) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {head}
        <Correction {...done} last={at + 1 === course.notions.length} />
        <After
          course={course}
          at={at}
          mastered={done.correction.mastered}
          resting={resting}
          onAgain={props.onAgain}
        />
      </main>
    );
  return (
    <main className="page quiz">
      {head}
      <p>{TEXTS.intro}</p>
      {changed && (
        <p ref={notice} tabIndex={-1} className="warn">
          {TEXTS.changed}
        </p>
      )}
      <div
        ref={list}
        className="questions"
        onClickCapture={(e) => {
          // A key's click has no click count.
          if (!opening || e.detail === 0) return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <Questions
          questions={questions}
          choices={choices}
          onChoose={(id, choice) => setChoices(new Map(choices).set(id, choice))}
          marked={refused ? missing : []}
          frozen={waiting}
          resting={opening}
        />
      </div>
      {refused && missing.length > 0 && (
        <p role="alert" className="warn">
          {TEXTS.missing(missing.map((i) => i + 1))}
        </p>
      )}
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      <div>
        <button
          className="primary"
          aria-disabled={waiting || resting}
          onKeyDown={ignoreHeldKey}
          onClick={() => void submit()}
        >
          {TEXTS.submit}
        </button>
      </div>
      <p role="status">{waiting && TEXTS.waiting}</p>
    </main>
  );
}

/** Where to go from the correction: the advised way first. Nothing is locked (ADR 0027). */
function After(props: {
  course: CourseView;
  at: number;
  mastered: boolean;
  /** Just after the correction appears: nothing here can be used yet. */
  resting: boolean;
  onAgain: () => void;
}) {
  const { course, at, resting } = props;
  const next = course.notions[at + 1];
  const onward = next ? (
    <Link key="onward" to={notionPage(next.id)} aria-disabled={resting}>
      {TEXTS.next(at + 2, next.title)}
    </Link>
  ) : (
    <Link key="onward" to="/" aria-disabled={resting}>
      {TEXTS.all}
    </Link>
  );
  const back = (
    <Link key="back" to={notionPage(course.notions[at]?.id ?? "")} aria-disabled={resting}>
      {TEXTS.notion}
    </Link>
  );
  return (
    <section className="after" aria-labelledby="after">
      <h2 id="after">{TEXTS.after}</h2>
      <div>{props.mastered ? [onward, back] : [back, onward]}</div>
      <div>
        <button aria-disabled={resting} onClick={props.onAgain}>
          {TEXTS.again}
        </button>
        <p>{TEXTS.latestCounts}</p>
      </div>
    </section>
  );
}
