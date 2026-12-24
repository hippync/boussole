const FRAGMENT = "#invitation=";

/**
 * The token of an invitation link (`/#invitation=<token>`), removed from the address bar. A fragment is never sent to
 * a server. The address becomes "/", whatever it was: an address such as "//" cannot be put back. The token is then kept in memory only: after a reload, the student opens the link again.
 */
export function takeInvitation(): string | null {
  if (!location.hash.startsWith(FRAGMENT)) return null;
  const token = location.hash.slice(FRAGMENT.length);
  history.replaceState(null, "", "/");
  return token || null;
}
