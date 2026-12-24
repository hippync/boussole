import { Home } from "./pages/Home.tsx";
import { NotionPage } from "./pages/NotionPage.tsx";
import { type Route, route } from "./router.tsx";

/** Every page of the app. All of them need a session: App.tsx asks for it. */
export const ROUTES: Route[] = [
  // One line per page.
  route("/", () => <Home />),
  route("/notions/:id", ({ id }) => <NotionPage id={id} />),
];
