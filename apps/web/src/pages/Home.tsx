import type { CourseView } from "@boussole/api-types";
import { AppHeader } from "../components/AppHeader.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import { allKnown, useQuizStatuses } from "../quiz-status.ts";
import { useLoad, Waiting } from "../load.tsx";
import { QuizStatus } from "../components/QuizStatus.tsx";
import { Link } from "../router.tsx";
import "./Home.css";
import { TEXTS } from "./quiz-texts.ts";

export function Home() {
  const course = useLoad<CourseView>("/course");
  return (
    <>
      <AppHeader />
      <main className="page">
        <PageTitle>Bienvenue dans Boussole</PageTitle>
        {course.data ? <Notions {...course.data} /> : <Waiting loads={[course]} />}
      </main>
    </>
  );
}

function Notions({ title, notions }: CourseView) {
  const { load, of } = useQuizStatuses();
  const known = allKnown(notions.map((n) => of(n.id)));
  return (
    <>
      <h2 className="course-title">{title}</h2>
      {notions.length === 0 && <p>Ce cours n'a pas encore de notion.</p>}
      {known && known.length > 0 && <p className="counts">{TEXTS.counts(known)}</p>}
      {load.error && (
        <p className="statuses-missing">
          {TEXTS.statusesNotLoaded} <button onClick={load.retry}>Réessayer</button>
        </p>
      )}
      <ol className="notions">
        {notions.map((n, i) => (
          <li key={n.id}>
            <Link to={`/notions/${encodeURIComponent(n.id)}`}>
              <span className="number">{i + 1}</span>
              <span className="title">{n.title}</span>
              <span className="count">
                {n.exercise_count} exercice{n.exercise_count > 1 && "s"}
              </span>
              <QuizStatus status={of(n.id)} />
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}
