import { type ReactNode, useState } from "react";
import { Logo } from "./Logo.tsx";

/** The second click of a double click must not use the form that just opened. */
const REST_MS = 1000;

/**
 * Around sign-in and the form of a link (invitation, password reset), which replace each other. `moved`: when the student went from the other form to
 * this one. For a moment after that, a pointer does nothing; the keyboard works. A form opened directly works at once.
 */
export function AuthCard({ moved, children }: { moved?: number | undefined; children: ReactNode }) {
  // Kept from the opening: a refusal that arrives on a sign-in form already on screen does not stop it.
  const [opened] = useState(moved ?? -Infinity);
  return (
    <div
      className="card"
      onClickCapture={(e) => {
        // A key's click has no click count.
        if (e.detail === 0 || performance.now() - opened >= REST_MS) return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <Logo />
      {children}
    </div>
  );
}
