// The only place that calls the API. Paths are those of the API; the browser reaches them under /api.

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** Runs a page's request, or refuses it. App.tsx sets it: it knows whose page is on screen. */
export type Guard = <T>(send: () => Promise<Result<T>>) => Promise<Result<T>>;
let guard: Guard = (send) => send();
export function guardRequests(next: Guard): void {
  guard = next;
}

/** For the pages: sent only while the page on screen belongs to the open session. A 401 opens the sign-in dialog. */
export function api<T = unknown>(path: `/${string}`, body?: unknown): Promise<Result<T>> {
  return guard(() => request<T>(path, body));
}

const UNREACHABLE = "unreachable";

/**
 * The bare request, for the session itself (/me, /auth). GET without a body, POST with one. Never throws: a failure
 * gives the API's error code, or `unreachable`.
 */
export async function request<T = unknown>(path: `/${string}`, body?: unknown): Promise<Result<T>> {
  let error = UNREACHABLE;
  try {
    const res = await fetch(
      `/api${path}`,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
    );
    const data: unknown = await res.json();
    if (res.ok) return { ok: true, data: data as T };
    error = (data as { error?: string } | null)?.error ?? UNREACHABLE;
  } catch {
    // No network, or an answer that is not JSON.
  }
  return { ok: false, error };
}

const MESSAGES: Record<string, string> = {
  bad_request: "Remplis tous les champs.",
  invalid_credentials: "Courriel ou mot de passe incorrect.",
  no_single_course: "Ton compte n'est pas relié à un cours. Écris à la personne qui t'a invité.",
  weak_password: "Choisis un mot de passe d'au moins 10 caractères.",
  invalid_invitation:
    "Ce lien n'est plus valide : il a expiré ou a déjà servi. Si tu as déjà un compte, connecte-toi. Sinon, demande un nouveau lien.",
  account_exists: "Un compte existe déjà pour cette invitation. Connecte-toi.",
  unauthenticated: "Ta session a expiré. Reconnecte-toi.",
};

/** What the student reads for an error code. */
export function errorMessage(error: string): string {
  return MESSAGES[error] ?? "Boussole ne répond pas. Réessaie dans un moment.";
}
