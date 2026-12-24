import { useEffect, useRef, useState } from "react";
import { errorMessage, type Guard, guardRequests, request } from "./api.ts";
import { takeInvitation } from "./invitation.ts";
import { AccountOpen, Invitation } from "./pages/Invitation.tsx";
import { NotFound } from "./pages/NotFound.tsx";
import { SignIn } from "./pages/SignIn.tsx";
import { navigate, usePath } from "./router.tsx";
import { ROUTES } from "./routes.tsx";
import { ExpiredContext, type SignOut, SignOutContext } from "./session.ts";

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

  /** The latest /me check: the only one that counts, so a late answer changes nothing. Gives its error code. */
  const check = useRef<Promise<string | null>>(Promise.resolve(null));
  const checks = useRef(0);
  /** Whose page is on screen. */
  const owner = useRef<string | null>(null);
  /** Where the focus was when the dialog opened. */
  const focused = useRef<Element | null>(null);

  const expire = () => {
    if (!document.activeElement?.closest("[role=dialog]")) focused.current = document.activeElement;
    setSession((s) => (s.state === "signed_in" ? { ...s, expired: true } : s));
  };
  /** When it fails, a page or a sign-in form already on screen stays there. */
  const refresh = (): Promise<string | null> => {
    const mine = ++checks.current;
    check.current = (async () => {
      const me = await request<{ user_id: string }>("/me");
      if (checks.current !== mine) return check.current;
      if (me.ok) {
        owner.current = me.data.user_id;
        setSession({ state: "signed_in", userId: me.data.user_id, expired: false });
        return null;
      }
      const { error } = me;
      if (owner.current !== null) {
        if (error === "unauthenticated") expire();
      } else
        setSession((s) => {
          if (s.state === "signed_out") return s;
          return error === "unauthenticated" ? { state: "signed_out" } : { state: "failed", error };
        });
      return error;
    })();
    return check.current;
  };
  /** Null when the page on screen still belongs to the open session, as far as the latest check knows. */
  const refusal = async (): Promise<string | null> => {
    const asking = owner.current;
    const error = (await check.current) && (await refresh());
    return error ?? (owner.current === asking ? null : "unauthenticated");
  };
  const guard: Guard = async (send) => {
    const error = await refusal();
    if (error) return { ok: false, error };
    const before = checks.current;
    const result = await send();
    // After a newer check, this 401 is about an older session.
    if (!result.ok && result.error === "unauthenticated" && checks.current === before) expire();
    return result;
  };
  const signOut: SignOut = async () => {
    const error = await refusal();
    // Another account, or none: the check already changed the screen, and there is nothing of this student's to close.
    if (error) return error === "unauthenticated" ? null : error;
    const result = await request("/auth/logout", {});
    if (!result.ok) return result.error;
    // A check still under way is about the closed session.
    checks.current++;
    check.current = Promise.resolve(null);
    owner.current = null;
    // The next student to sign in here starts from the home page.
    navigate("/");
    setSession({ state: "signed_out" });
    return null;
  };

  useEffect(() => {
    guardRequests(guard);
    // An invitation link opened in a tab where the app already runs only changes the fragment.
    const onHash = () => setToken((current) => takeInvitation() ?? current);
    // Another tab may have changed the account meanwhile.
    const onReturn = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    void refresh();
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, []);

  const expired = session.state === "signed_in" && session.expired;
  useEffect(() => {
    if (expired) return;
    if (focused.current instanceof HTMLElement && focused.current.isConnected) focused.current.focus();
    focused.current = null;
  }, [expired]);

  if (session.state === "loading") return <p className="notice">Chargement…</p>;
  if (token !== null) {
    const leave = () => setToken(null);
    if (session.state === "signed_in" && !session.expired)
      return <AccountOpen onSignOut={signOut} onKeep={leave} />;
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
        <SignOutContext value={signOut}>
          <ExpiredContext value={session.expired}>{page}</ExpiredContext>
        </SignOutContext>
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
