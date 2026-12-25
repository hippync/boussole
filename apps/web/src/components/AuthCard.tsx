import { type ReactNode, useState } from "react";
import { Logo } from "./Logo.tsx";

/** The second click of a double click must not use the form that just opened. */
const REST_MS = 1000;

/** Around sign-in and the invitation, which replace each other. For a moment, a pointer does nothing; the keyboard works. */
export function AuthCard({ children }: { children: ReactNode }) {
  const [opened] = useState(() => performance.now());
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
