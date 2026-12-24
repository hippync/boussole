import { Home } from "./pages/Home.tsx";
import { type Route, route } from "./router.tsx";

/** Every page of the app, one line each. All of them need a session: App.tsx asks for it. */
export const ROUTES: Route[] = [route("/", () => <Home />)];
