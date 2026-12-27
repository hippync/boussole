import { request } from "../api.ts";
import { AuthCard } from "../components/AuthCard.tsx";
import { AuthForm, PasswordField } from "../components/AuthForm.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import type { LinkFormProps } from "./Invitation.tsx";

/** The page of a reset link: the account exists, only its password changes. */
export function PasswordReset(props: LinkFormProps) {
  return (
    <main className="narrow">
      <AuthCard moved={props.moved}>
        <PageTitle>Choisis un nouveau mot de passe</PageTitle>
        <p>Ta progression ne change pas. Tes autres sessions seront fermées.</p>
        <AuthForm
          submitLabel="Enregistrer et me connecter"
          onSubmit={async ({ password }) => {
            const result = await request("/auth/password-reset", { token: props.token, password });
            if (result.ok) await props.onAccepted();
            else if (result.error === "invalid_reset") props.onRefused(result.error);
            else return result.error;
            return null;
          }}
        >
          <PasswordField autoComplete="new-password" hint="Au moins 10 caractères." />
        </AuthForm>
        <button className="plain" onClick={props.onSignIn}>
          Je me souviens de mon mot de passe
        </button>
      </AuthCard>
    </main>
  );
}
