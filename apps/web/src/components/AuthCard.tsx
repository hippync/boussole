import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { Logo } from "./Logo.tsx";

/** The second click of a double click must not use the form that just opened. */
const REST_MS = 1000;

/** The card has just opened: its buttons and its check box say that a pointer cannot use them yet. */
export const RestingContext = createContext(false);

/**
 * Around sign-in and the form of a link (invitation, password reset), which replace each other. `moved`: when the student went from the other form to
 * this one. For a moment after that, a pointer does nothing; the keyboard works. A form opened directly works at once.
 */
export function AuthCard({ moved, children }: { moved?: number | undefined; children: ReactNode }) {
  // Kept from the opening: a refusal that arrives on a sign-in form already on screen does not stop it.
  const [resting, setResting] = useState(moved !== undefined && performance.now() - moved < REST_MS);
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setResting(false), REST_MS);
    return () => clearTimeout(timer);
  }, [resting]);
  return (
    <div
      className="card"
      onClickCapture={(e) => {
        // A key's click has no click count.
        if (!resting || e.detail === 0) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Logo />
      <RestingContext value={resting}>{children}</RestingContext>
    </div>
  );
}

/** The way from one form to the other, below it. */
export function OtherForm(props: { onClick: () => void; children: ReactNode }) {
  return (
    <button className="plain" aria-disabled={useContext(RestingContext)} onClick={props.onClick}>
      {props.children}
    </button>
  );
}
