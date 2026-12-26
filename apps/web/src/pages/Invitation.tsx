import { useState } from "react";
import { errorMessage, request } from "../api.ts";
import { AuthCard } from "../components/AuthCard.tsx";
import { AuthForm, PasswordField } from "../components/AuthForm.tsx";
import { Logo } from "../components/Logo.tsx";
import { PageTitle } from "../components/PageTitle.tsx";
import type { SignOut } from "../session.ts";

/** The server's answers after which this invitation can no longer be used. */
const REFUSED = ["invalid_invitation", "account_exists"];

export function Invitation(props: {
  token: string;
  moved?: number | undefined;
  onAccepted: () => Promise<void>;
  onRefused: (error: string) => void;
  onSignIn: () => void;
}) {
  return (
    <main className="narrow">
      <AuthCard moved={props.moved}>
        <PageTitle>Choisis ton mot de passe</PageTitle>
        <p>Pour te connecter ensuite, utilise l'adresse courriel qui a reçu l'invitation.</p>
        <AuthForm
          submitLabel="Créer mon compte"
          onSubmit={async ({ password }) => {
            const result = await request("/auth/invitations/accept", { token: props.token, password });
            if (result.ok) await props.onAccepted();
            else if (REFUSED.includes(result.error)) props.onRefused(result.error);
            else return result.error;
            return null;
          }}
        >
          <PasswordField autoComplete="new-password" hint="Au moins 10 caractères." />
        </AuthForm>
        <button className="plain" onClick={props.onSignIn}>
          J'ai déjà un compte
        </button>
      </AuthCard>
    </main>
  );
}

/** An invitation opened while an account is open: accepting it would silently replace that session. */
export function AccountOpen({ onSignOut, onKeep }: { onSignOut: SignOut; onKeep: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="narrow">
      <div className="card">
        <Logo />
        <PageTitle>Un compte est déjà ouvert</PageTitle>
        <p>Déconnecte-toi d'abord pour utiliser cette invitation.</p>
        {error && (
          <p role="alert" className="warn">
            {errorMessage(error)}
          </p>
        )}
        <button className="primary" onClick={async () => setError(await onSignOut())}>
          Se déconnecter
        </button>
        <button className="plain" onClick={onKeep}>
          Garder ce compte
        </button>
      </div>
    </main>
  );
}
