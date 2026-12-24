import { useEffect, useState } from "react";
import { api, errorMessage, onSessionExpired } from "./api.ts";
import { takeInvitation } from "./invitation.ts";
import { Invitation } from "./pages/Invitation.tsx";
import { NotFound } from "./pages/NotFound.tsx";
import { SignIn } from "./pages/SignIn.tsx";
import { navigate, usePath } from "./router.tsx";
import { ROUTES } from "./routes.tsx";
import { type SignOut, SignOutContext } from "./session.ts";

type Session =
  | { state: "loading" }
  | { state: "signed_out" }
  | { state: "failed"; error: string }
  /** `expired`: the page stays, under a sign-in dialog, so nothing typed is lost. */
  | { state: "signed_in"; userId: string; expired: boolean };

export function App({ invitation, routes = ROUTES }: { invitation: string | null; routes?: typeof ROUTES }) {
  const [token, setToken] = useState(invitation);
  const [session, setSession] = useState<Session>({ state: "loading" });
  const path = usePath();

  /** Gives the error code when it failed. A page or a sign-in form already on screen then stays there. */
  const refresh = async (): Promise<string | null> => {
    const me = await api<{ user_id: string }>("/me");
    if (me.ok) {
      setSession({ state: "signed_in", userId: me.data.user_id, expired: false });
      return null;
    }
    setSession((s) => {
      if (s.state === "signed_in" || s.state === "signed_out") return s;
      return me.error === "unauthenticated" ? { state: "signed_out" } : { state: "failed", error: me.error };
    });
    return me.error;
  };
  const signOut: SignOut = async () => {
    const result = await api("/auth/logout", {});
    if (!result.ok) return result.error;
    // The next student to sign in here starts from the home page.
    navigate("/");
    setSession({ state: "signed_out" });
    return null;
  };

  useEffect(() => {
    onSessionExpired(() => setSession((s) => (s.state === "signed_in" ? { ...s, expired: true } : s)));
    // An invitation link opened in a tab where the app already runs only changes the fragment.
    const onHash = () => setToken((current) => takeInvitation() ?? current);
    window.addEventListener("hashchange", onHash);
    void refresh();
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (token !== null) {
    const leave = () => setToken(null);
    return (
      <Invitation
        token={token}
        onAccepted={async () => {
          await refresh();
          leave();
        }}
        onSignIn={leave}
      />
    );
  }
  if (session.state === "loading") return <p className="notice">Chargement…</p>;
  if (session.state === "failed")
    return (
      <main className="narrow">
        <p role="alert">{errorMessage(session.error)}</p>
        <button className="primary" onClick={() => void refresh()}>
          Réessayer
        </button>
      </main>
    );
  if (session.state === "signed_out")
    return (
      <main className="narrow">
        <SignIn title="Connexion" onSignedIn={refresh} />
      </main>
    );

  const page = routes.map((match) => match(path)).find((found) => found !== null) ?? <NotFound />;
  return (
    <>
      {/* Another page or another account starts afresh. */}
      <div key={`${session.userId} ${path}`} inert={session.expired}>
        <SignOutContext value={signOut}>{page}</SignOutContext>
      </div>
      {session.expired && (
        <div className="overlay">
          <div className="narrow" role="dialog" aria-modal="true" aria-labelledby="sign-in-title">
            <SignIn
              title="Ta session a expiré"
              note="Reconnecte-toi : ton texte est toujours là."
              onSignedIn={refresh}
            />
          </div>
        </div>
      )}
    </>
  );
}
