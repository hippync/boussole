import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { errorMessage, request } from "./api.ts";
import { keepDraftsOf } from "./drafts.ts";
import { takeInvitation, takeReset } from "./invitation.ts";
import { AccountOpen, Invitation } from "./pages/Invitation.tsx";
import { NotFound } from "./pages/NotFound.tsx";
import { PasswordReset } from "./pages/PasswordReset.tsx";
import { SignIn } from "./pages/SignIn.tsx";
import { navigate, usePath } from "./router.tsx";
import { ROUTES } from "./routes.tsx";
import {
  type Api,
  ApiContext,
  ExpiredContext,
  NothingKeptContext,
  type SignOut,
  SignOutContext,
  UserContext,
} from "./session.ts";

/** /me is quick: past this, the server is not answering. */
const CHECK_LIMIT_MS = 5000;

/** The request was refused, but the page is still this account's: it can be sent again. */
const TRY_AGAIN = "try_again";

type Session =
  | { state: "loading" }
  | { state: "signed_out" }
  | { state: "failed"; error: string }
  /** `expired`: the page stays, under a sign-in dialog, so nothing typed is lost. */
  | { state: "signed_in"; userId: string; expired: boolean };

/**
 * The one-time link the student opened, in memory only: an invitation, or a password reset. `atSignIn`: the student went
 * to sign-in and can come back. Once it has served or was refused, the token is gone. `moved`: when the student last
 * went from one form to the other.
 */
type Invited = {
  token: string | null;
  reset: boolean;
  atSignIn: boolean;
  moved?: number;
  refused?: string;
} | null;

const opened = (invitation: string | null, reset: string | null): Invited => {
  const token = reset ?? invitation;
  return token === null ? null : { token, reset: reset !== null, atSignIn: false };
};

export function App({
  invitation,
  reset: resetToken = null,
  routes = ROUTES,
}: {
  invitation: string | null;
  reset?: string | null;
  routes?: typeof ROUTES;
}) {
  const [invited, setInvited] = useState<Invited>(() => opened(invitation, resetToken));
  const [session, setSession] = useState<Session>({ state: "loading" });
  /** The page on screen says that there is nothing at this address. */
  const [nothingKept, setNothingKept] = useState(false);
  const path = usePath();

  /** The latest /me check: the only one that counts, so a late answer changes nothing. Gives its error code. */
  const check = useRef<Promise<string | null>>(Promise.resolve(null));
  const checks = useRef(0);
  const checking = useRef(new AbortController());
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
    // Whoever waits for the previous check then waits for this one.
    checking.current.abort();
    const stop = (checking.current = new AbortController());
    check.current = (async () => {
      const me = await request<{ user_id: string }>("/me", undefined, { limitMs: CHECK_LIMIT_MS, stop });
      if (checks.current !== mine) return check.current;
      if (me.ok) {
        owner.current = me.data.user_id;
        keepDraftsOf(me.data.user_id);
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
  /** Null when `userId` still has the open session, as far as the latest check knows. */
  const refusal = async (userId: string | null): Promise<string | null> => {
    const error = (await check.current) && (await refresh());
    return error ?? (owner.current === userId ? null : "unauthenticated");
  };
  const callApi =
    (userId: string, onScreen: () => boolean): Api =>
    async (path, body, limitMs) => {
      const error = (await refusal(userId)) ?? (onScreen() ? null : "unauthenticated");
      if (error) return { ok: false, error };
      const refused = () => (owner.current === userId ? TRY_AGAIN : "unauthenticated");
      const before = checks.current;
      const result = await request(path, body, { userId, ...(limitMs === undefined ? {} : { limitMs }) });
      // The new account's page replaces this one.
      if (!result.ok && result.error === "account_changed")
        return { ok: false, error: (await refresh()) ?? refused() };
      // After a newer check, this 401 is about an older session.
      if (!result.ok && result.error === "unauthenticated") {
        if (checks.current !== before)
          return {
            ok: false,
            error: (await check.current) === "unauthenticated" ? "unauthenticated" : refused(),
          };
        expire();
      }
      return result as never;
    };
  const signOut: SignOut = async () => {
    const error = await refusal(session.state === "signed_in" ? session.userId : null);
    // Another account, or none: the check already changed the screen, and there is nothing of this student's to close.
    if (error) return error === "unauthenticated" ? null : error;
    const result = await request("/auth/logout", {});
    if (!result.ok) return result.error;
    // A check still under way is about the closed session.
    checks.current++;
    check.current = Promise.resolve(null);
    owner.current = null;
    keepDraftsOf(null);
    // The next student to sign in here starts from the home page.
    navigate("/");
    setSession({ state: "signed_out" });
    return null;
  };

  useEffect(() => {
    // A link opened in a tab where the app already runs only changes the fragment.
    const onHash = () => {
      const next = opened(takeInvitation(), takeReset());
      if (next) setInvited(next);
    };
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

  const open = session.state === "signed_in" && !session.expired;
  useEffect(() => {
    // An account is open: only a link's form on screen is still offered, not one left behind a sign-in form. A refusal,
    // even one that arrives now, is not for the next student.
    if (open && invited?.atSignIn) setInvited(null);
  }, [open, invited]);

  const expired = session.state === "signed_in" && session.expired;
  useEffect(() => {
    if (expired) return;
    if (focused.current instanceof HTMLElement && focused.current.isConnected) focused.current.focus();
    focused.current = null;
  }, [expired]);

  if (session.state === "loading") return <p className="notice">Chargement…</p>;
  const token = invited?.token ?? null;
  const reset = invited?.reset ?? false;
  /** Never another link, opened since. */
  const replaceLink = (next: Invited) => setInvited((i) => (i?.token === token ? next : i));
  if (token !== null && !invited?.atSignIn) {
    if (session.state === "signed_in" && !session.expired)
      return <AccountOpen reset={reset} onSignOut={signOut} onKeep={() => setInvited(null)} />;
    const LinkForm = reset ? PasswordReset : Invitation;
    return (
      <LinkForm
        // Another link starts afresh.
        key={token}
        token={token}
        moved={invited?.moved}
        onAccepted={async () => {
          await refresh();
          replaceLink(null);
        }}
        onRefused={(refused) => {
          replaceLink({ token: null, reset, atSignIn: true, moved: performance.now(), refused });
          // The server answers again: the check that failed no longer hides the sign-in page.
          setSession((s) => (s.state === "failed" ? { state: "signed_out" } : s));
        }}
        onSignIn={() => setInvited({ token, reset, atSignIn: true, moved: performance.now() })}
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
  const signIn = {
    backLabel: reset ? "Revenir au nouveau mot de passe" : "Revenir à mon invitation",
    refused: invited?.refused,
    moved: invited?.moved,
    onBack:
      token === null
        ? undefined
        : () => setInvited({ token, reset, atSignIn: false, moved: performance.now() }),
    onSignedIn: () => {
      replaceLink(null);
      return refresh();
    },
  };
  if (session.state === "signed_out")
    return (
      <main className="narrow">
        <SignIn title="Connexion" {...signIn} />
      </main>
    );

  const found = routes.map((match) => match(path)).find((match) => match !== null);
  const page = found?.page ?? <NotFound />;
  // Behind the form of a link, the page was closed: what it held may be gone.
  const kept = invited === null && !nothingKept ? found?.kept : undefined;
  return (
    <>
      {/* Another page or another account starts afresh. */}
      <div key={`${session.userId} ${path}`} inert={session.expired}>
        <SignOutContext value={signOut}>
          <UserContext value={session.userId}>
            <PageApi connect={(onScreen) => callApi(session.userId, onScreen)}>
              <ExpiredContext value={session.expired}>
                <NothingKeptContext value={setNothingKept}>{page}</NothingKeptContext>
              </ExpiredContext>
            </PageApi>
          </UserContext>
        </SignOutContext>
      </div>
      {session.expired && (
        <div className="overlay">
          <div className="narrow" role="dialog" aria-modal="true" aria-labelledby="sign-in-title">
            <SignIn title="Ta session a expiré" note={kept ?? "Reconnecte-toi pour continuer."} {...signIn} />
          </div>
        </div>
      )}
    </>
  );
}

/** Gives a page its own way to call the API, which stops working with the page. */
function PageApi(props: { connect: (onScreen: () => boolean) => Api; children: ReactNode }) {
  const onScreen = useRef(false);
  const [api] = useState(() => props.connect(() => onScreen.current));
  // A layout effect: it runs before the page's own effects, which may call the API at once.
  useLayoutEffect(() => {
    onScreen.current = true;
    return () => void (onScreen.current = false);
  }, []);
  return <ApiContext value={api}>{props.children}</ApiContext>;
}
