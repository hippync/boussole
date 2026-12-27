import type { CourseView, NotionView, Passage } from "@boussole/api-types";
import { NotionVisual } from "@boussole/course-pack";
import { AppHeader } from "../components/AppHeader.tsx";
import { Gauge } from "../components/Gauge.tsx";
import { Needle } from "../components/Logo.tsx";
import { Markdown } from "../components/Markdown.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import { ProgressSegments } from "../components/ProgressSegments.tsx";
import { StepStack } from "../components/StepStack.tsx";
import { QuizStatus } from "../components/QuizStatus.tsx";
import { useQuizStatuses } from "../quiz-status.ts";
import { useLoad, Waiting } from "../load.tsx";
import { Link } from "../router.tsx";
import { NotFound } from "./NotFound.tsx";
import "./NotionPage.css";
import { TEXTS } from "./quiz-texts.ts";

const SOURCES: Record<NotionView["source"], string> = {
  prof: "Notes du prof",
  hors_cours: "Hors cours : sources ouvertes",
  perso: "Tes documents",
};

export function NotionPage({ id }: { id: string }) {
  const course = useLoad<CourseView>("/course");
  const notion = useLoad<NotionView>(`/notions/${encodeURIComponent(id)}`);
  if (notion.error === "unknown_notion")
    return <NotFound title="Notion introuvable" text="Cette notion ne fait pas partie de ton cours." />;
  if (!course.data || !notion.data)
    return (
      <>
        <AppHeader mode="Mode Étude" />
        <main className="page">
          <Waiting loads={[notion, course]} />
        </main>
      </>
    );
  return <Loaded course={course.data} notion={notion.data} />;
}

function Loaded({ course, notion }: { course: CourseView; notion: NotionView }) {
  const { of } = useQuizStatuses();
  const status = of(notion.id);
  const at = course.notions.findIndex((n) => n.id === notion.id);
  const place = `Notion ${at + 1} sur ${course.notions.length}`;
  const [first, ...others] = notion.passages;
  const visuals = notion.visuals.map(showVisual).filter((visual) => visual !== null);
  return (
    <>
      <AppHeader course={course.title} mode="Mode Étude">
        <ProgressSegments
          current={at + 1}
          total={course.notions.length}
          label={place}
          statuses={course.notions.map((n) => of(n.id))}
        />
      </AppHeader>
      <main className="page notion">
        <div className="notion-head">
          <p className="place">{place}</p>
          <PageTitle>{notion.title}</PageTitle>
          <p className="source">{SOURCES[notion.source]}</p>
        </div>
        {first && <PassageText passage={first} notion={notion} />}
        {!first && visuals.length === 0 && <p>Cette notion n'a pas encore de contenu.</p>}
        {visuals}
        {others.map((passage) => (
          <PassageText key={passage.id} passage={passage} notion={notion} />
        ))}
        {notion.exercises.length > 0 && (
          <section className="exercises" aria-labelledby="exercises">
            <h2 id="exercises">Exercices</h2>
            <ul>
              {notion.exercises.map((exercise) => (
                <li key={exercise}>
                  <Link to={`/exercices/${encodeURIComponent(exercise)}`}>Exercice {exercise}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="notion-quiz" aria-labelledby="quiz">
          <h2 id="quiz">{TEXTS.mode}</h2>
          <QuizStatus status={status} />
          {status === "not_taken" && notion.exercises.length > 0 && <p>{TEXTS.exercisesFirst}</p>}
          <Link to={`/notions/${encodeURIComponent(notion.id)}/quiz`}>{TEXTS.open[status ?? "unknown"]}</Link>
        </section>
        <nav className="neighbours" aria-label="Notions voisines">
          <Neighbour course={course} at={at - 1} before="← " />
          <Neighbour course={course} at={at + 1} after=" →" />
        </nav>
      </main>
    </>
  );
}

/** Many summaries open with the title of their card: "**À retenir :** …". Only there, bold or not, with its colon. */
const TITLE_AGAIN = /^\s*(?:\*\*À retenir\s*:\s*\*\*|\*\*À retenir\*\*\s*:|À retenir\s*:)\s*/;

function PassageText({ passage, notion }: { passage: Passage; notion: NotionView }) {
  const summary = passage.type === "summary";
  const text = (
    <div>
      {summary && <h2>À retenir</h2>}
      {passage.source !== notion.source && <p className="source">{SOURCES[passage.source]}</p>}
      <Markdown text={summary ? passage.text.replace(TITLE_AGAIN, "") : passage.text} />
    </div>
  );
  if (!summary) return text;
  return (
    <div className="card summary">
      <Needle size={24} />
      {text}
    </div>
  );
}

/** A visual this version cannot show, or whose data is not valid, leaves no trace. */
function showVisual(data: unknown, i: number) {
  const visual = NotionVisual.safeParse(data).data;
  if (!visual) return null;
  if (visual.template === "step_stack")
    return <StepStack key={i} title={visual.title} steps={visual.steps} />;
  const { title, limit, unit, segments } = visual;
  return <Gauge key={i} title={title} limit={limit} unit={unit} segments={segments} />;
}

function Neighbour({
  course,
  at,
  before,
  after,
}: {
  course: CourseView;
  at: number;
  before?: string;
  after?: string;
}) {
  const notion = course.notions[at];
  if (!notion) return null;
  return (
    <Link to={`/notions/${encodeURIComponent(notion.id)}`} className={after && "next"}>
      {before}Notion {at + 1} : {notion.title}
      {after}
    </Link>
  );
}
