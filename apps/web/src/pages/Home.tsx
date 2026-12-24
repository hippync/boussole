import type { CourseView } from "@boussole/api-types";
import { AppHeader } from "../components/AppHeader.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import { useLoad, Waiting } from "../load.tsx";
import { Link } from "../router.tsx";
import "./Home.css";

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
  return (
    <>
      <h2 className="course-title">{title}</h2>
      {notions.length === 0 && <p>Ce cours n'a pas encore de notion.</p>}
      <ol className="notions">
        {notions.map((n, i) => (
          <li key={n.id}>
            <Link to={`/notions/${encodeURIComponent(n.id)}`}>
              <span className="number">{i + 1}</span>
              <span className="title">{n.title}</span>
              <span className="count">
                {n.exercise_count} exercice{n.exercise_count > 1 && "s"}
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </>
  );
}
