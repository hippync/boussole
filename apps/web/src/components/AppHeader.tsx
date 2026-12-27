import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { errorMessage } from "../api.ts";
import { Link } from "../router.tsx";
import { SignOutContext } from "../session.ts";
import "./AppHeader.css";
import { Logo } from "./Logo.tsx";

/** Top of every signed-in page. `mode` is the full label, such as "Mode Étude"; `practice` colours it for exercises. `children`: under the bar, for the progress. */
export function AppHeader({
  course,
  mode,
  practice,
  children,
}: {
  course?: string;
  mode?: string;
  practice?: boolean;
  children?: ReactNode;
}) {
  const signOut = useContext(SignOutContext);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  return (
    <header className="app-header">
      <div>
        <Link to="/" className="home-link" aria-label="Boussole">
          <Logo />
        </Link>
        {course && <span className="course">{course}</span>}
        {mode && <span className={practice ? "pill practice" : "pill"}>{mode}</span>}
        <div
          className="menu"
          ref={menu}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            setOpen(false);
            button.current?.focus();
          }}
        >
          <button
            ref={button}
            aria-label="Menu"
            aria-expanded={open}
            aria-controls="menu"
            onClick={() => setOpen(!open)}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path
                d="M3 5h12M3 9h12M3 13h12"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
            <span>Menu</span>
          </button>
          <div id="menu" hidden={!open}>
            <button
              onClick={async () => {
                const failed = await signOut();
                setOpen(false);
                setError(failed);
              }}
            >
              Se déconnecter
            </button>
          </div>
        </div>
      </div>
      {children}
      {error && <p role="alert">{errorMessage(error)}</p>}
    </header>
  );
}
