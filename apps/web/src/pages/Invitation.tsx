import { api } from "../api.ts";
import { AuthForm, PasswordField } from "../components/AuthForm.tsx";
import { Logo } from "../components/Logo.tsx";

export function Invitation(props: { token: string; onAccepted: () => Promise<void>; onSignIn: () => void }) {
  return (
    <main className="narrow">
      <div className="card">
        <Logo />
        <h1>Choisis ton mot de passe</h1>
        <p>Pour te connecter ensuite, utilise l'adresse courriel qui a reçu l'invitation.</p>
        <AuthForm
          submitLabel="Créer mon compte"
          onSubmit={async ({ password }) => {
            const result = await api("/auth/invitations/accept", { token: props.token, password });
            if (!result.ok) return result.error;
            await props.onAccepted();
            return null;
          }}
        >
          <PasswordField autoComplete="new-password" hint="Au moins 10 caractères." />
        </AuthForm>
        <button className="plain" onClick={props.onSignIn}>
          J'ai déjà un compte
        </button>
      </div>
    </main>
  );
}
