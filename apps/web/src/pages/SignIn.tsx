import { request } from "../api.ts";
import { AuthForm, PasswordField } from "../components/AuthForm.tsx";
import { Logo } from "../components/Logo.tsx";
import { PageTitle } from "../components/PageTitle.tsx";

/** Shown in place of the page asked for, or over it when the session expired: the address never changes. */
export function SignIn(props: { title: string; note?: string; onSignedIn: () => Promise<string | null> }) {
  return (
    <div className="card">
      <Logo />
      <PageTitle id="sign-in-title">{props.title}</PageTitle>
      {props.note && <p>{props.note}</p>}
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
          <input name="email" type="email" autoComplete="username" autoFocus />
        </label>
        <PasswordField autoComplete="current-password" />
      </AuthForm>
    </div>
  );
}
