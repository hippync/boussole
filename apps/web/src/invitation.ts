/** The token of an invitation link: `/#invitation=<token>`. */
export const takeInvitation = () => take("#invitation=");
/** The token of a link to choose a new password: `/#reinitialisation=<token>`. */
export const takeReset = () => take("#reinitialisation=");

/**
 * The token that follows `fragment` in the address, removed from the address bar. A fragment is never sent to
 * a server. The address becomes "/", whatever it was: an address such as "//" cannot be put back. The token is then kept in memory only: after a reload, the student opens the link again.
 */
function take(fragment: string): string | null {
  if (!location.hash.startsWith(fragment)) return null;
  const token = location.hash.slice(fragment.length);
  history.replaceState(null, "", "/");
  return token || null;
}
