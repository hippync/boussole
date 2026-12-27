import { Exercise } from "./pages/Exercise.tsx";
import { Home } from "./pages/Home.tsx";
import { NotionPage } from "./pages/NotionPage.tsx";
import { Quiz } from "./pages/Quiz.tsx";
import { type Route, route } from "./router.tsx";

/** Every page of the app. All of them need a session: App.tsx asks for it. */
export const ROUTES: Route[] = [
  // One line per page.
  route("/", () => <Home />),
  route("/exercices/:id", ({ id }) => <Exercise id={id} />, "Reconnecte-toi : ton texte est toujours là."),
  route("/notions/:id", ({ id }) => <NotionPage id={id} />),
  route("/notions/:id/quiz", ({ id }) => <Quiz id={id} />, "Reconnecte-toi : tes choix sont toujours là."),
];
