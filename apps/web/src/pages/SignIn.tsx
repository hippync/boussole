import { errorMessage, request } from "../api.ts";
import { AuthCard } from "../components/AuthCard.tsx";
import { AuthForm, PasswordField } from "../components/AuthForm.tsx";
import { PageTitle } from "../components/PageTitle.tsx";

/** Shown in place of the page asked for, or over it when the session expired: the address never changes. */
export function SignIn(props: {
  title: string;
  note?: string;
  /** Why the link the student came from cannot be used: an error code. */
  refused?: string | undefined;
  moved?: number | undefined;
  /** Back to the form of the link the student came from. */
  onBack?: (() => void) | undefined;
  backLabel: string;
  onSignedIn: () => Promise<string | null>;
}) {
  // After the form of a link, the title takes the focus: a screen reader then says that the form changed.
  const direct = !props.refused && !props.onBack;
  return (
    <AuthCard moved={props.moved}>
      <PageTitle id="sign-in-title">{props.title}</PageTitle>
      {props.note && <p>{props.note}</p>}
      {props.refused && (
        <p role="alert" className="warn">
          {errorMessage(props.refused)}
        </p>
      )}
      <AuthForm
        submitLabel="Se connecter"
        onSubmit={async ({ email, password }) => {
          const result = await request("/auth/login", { email, password });
          if (!result.ok) return result.error;
          return props.onSignedIn();
        }}
      >
        <label>
          <span>Courriel</span>
          <input name="email" type="email" autoComplete="username" autoFocus={direct} />
        </label>
        <PasswordField autoComplete="current-password" />
      </AuthForm>
      <p className="hint">Mot de passe oublié ? Écris à la personne qui t'a invité.</p>
      {props.onBack && (
        <button className="plain" onClick={props.onBack}>
          {props.backLabel}
        </button>
      )}
    </AuthCard>
  );
}
