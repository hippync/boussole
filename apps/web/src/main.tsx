import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Latin files only, served by the app: no request to a font server (licence: public/polices-licence.txt).
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/space-grotesk/latin-600.css";
// Before the components, whose own styles come after.
import "./styles.css";
import { App } from "./App.tsx";
import { takeInvitation, takeReset } from "./invitation.ts";

// Before the first render, so the token leaves the address bar at once.
const invitation = takeInvitation();
const reset = takeReset();
const root = document.getElementById("root");
if (!root) throw new Error("No #root in index.html");
createRoot(root).render(
  <StrictMode>
    <App invitation={invitation} reset={reset} />
  </StrictMode>,
);
