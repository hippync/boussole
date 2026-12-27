import { type ReactNode, useContext, useState } from "react";
import { errorMessage } from "../api.ts";
import { RestingContext } from "./AuthCard.tsx";
import "./AuthForm.css";
import { ignoreHeldKey } from "./held-key.ts";

/** Shared by sign-in, the invitation and the password reset: one request at a time, and the error in French above the button. */
export function AuthForm(props: {
  submitLabel: string;
  /** Sends the form; gives an error code, or null when it worked. */
  onSubmit: (fields: Record<"email" | "password", string>) => Promise<string | null>;
  children: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const resting = useContext(RestingContext);
  return (
    <form
      noValidate
      // Enter held on the button that opened this form.
      onKeyDown={ignoreHeldKey}
      onSubmit={async (e) => {
        e.preventDefault();
        if (sending) return;
        const data = new FormData(e.currentTarget);
        setSending(true);
        setError(null);
        setError(
          await props.onSubmit({
            email: String(data.get("email") ?? ""),
            password: String(data.get("password") ?? ""),
          }),
        );
        setSending(false);
      }}
    >
      {props.children}
      {error && (
        <p role="alert" className="warn">
          {errorMessage(error)}
        </p>
      )}
      <button className="primary" aria-disabled={sending || resting}>
        {props.submitLabel}
      </button>
    </form>
  );
}

export function PasswordField({ autoComplete, hint }: { autoComplete: string; hint?: string }) {
  const [shown, setShown] = useState(false);
  const resting = useContext(RestingContext);
  return (
    <>
      <label>
        <span>Mot de passe</span>
        <input
          name="password"
          type={shown ? "text" : "password"}
          autoComplete={autoComplete}
          aria-describedby={hint ? "password-hint" : undefined}
        />
      </label>
      {hint && (
        <p id="password-hint" className="hint">
          {hint}
        </p>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={shown}
          aria-disabled={resting}
          onChange={(e) => setShown(e.target.checked)}
        />
        <span>Afficher le mot de passe</span>
      </label>
    </>
  );
}
