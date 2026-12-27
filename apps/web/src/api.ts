// The only place that calls the API. Paths are those of the API; the browser reaches them under /api.

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** Gives up on an answer that does not come. A turn takes almost 5 s at most. */
const REQUEST_LIMIT_MS = 15_000;

export const UNREACHABLE = "unreachable";

interface Options {
  limitMs?: number;
  /** Cancels the request, as the time limit does. */
  stop?: AbortController;
  /** Whose page is asking: the server refuses when the session is another account's. */
  userId?: string;
}

/**
 * The bare request, for the session itself (/me, /auth). GET without a body, POST with one. Never throws: a failure
 * gives the API's error code, or `unreachable`.
 */
export async function request<T = unknown>(
  path: `/${string}`,
  body?: unknown,
  { limitMs = REQUEST_LIMIT_MS, stop = new AbortController(), userId }: Options = {},
): Promise<Result<T>> {
  let error = UNREACHABLE;
  const headers: Record<string, string> = userId === undefined ? {} : { "x-boussole-user": userId };
  const timer = setTimeout(() => stop.abort(), limitMs);
  try {
    const res = await fetch(
      `/api${path}`,
      body === undefined
        ? { headers, signal: stop.signal }
        : {
            method: "POST",
            signal: stop.signal,
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify(body),
          },
    );
    const data: unknown = await res.json();
    if (res.ok) return { ok: true, data: data as T };
    error = (data as { error?: string } | null)?.error ?? UNREACHABLE;
  } catch {
    // No network, no answer in time, or an answer that is not JSON.
  } finally {
    clearTimeout(timer);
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
  invalid_reset:
    "Ce lien n'est plus valide : il a expiré, a déjà servi ou a été remplacé. Si tu viens de changer ton mot de passe, connecte-toi avec le nouveau. Sinon, demande un autre lien à la personne qui t'a invité.",
  account_exists: "Un compte existe déjà pour cette invitation. Connecte-toi.",
  unauthenticated: "Ta session a expiré. Reconnecte-toi.",
};

/** What the student reads for an error code. */
export function errorMessage(error: string): string {
  return MESSAGES[error] ?? "Boussole ne répond pas. Réessaie dans un moment.";
}
