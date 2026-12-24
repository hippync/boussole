// What the student typed and has not got right yet, in this browser tab only: the server never stores it. It survives a
// reload and a visit to the notion page.
const PREFIX = "boussole:draft:";
const keyOf = (userId: string, exerciseId: string) => `${PREFIX}${userId}:${exerciseId}`;

export function readDraft(userId: string, exerciseId: string): string {
  return sessionStorage.getItem(keyOf(userId, exerciseId)) ?? "";
}

/** An empty text removes the draft. */
export function writeDraft(userId: string, exerciseId: string, text: string): void {
  if (text === "") sessionStorage.removeItem(keyOf(userId, exerciseId));
  else sessionStorage.setItem(keyOf(userId, exerciseId), text);
}

/** Removes every other account's drafts; all of them with null. */
export function keepDraftsOf(userId: string | null): void {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith(PREFIX) && (userId === null || !key.startsWith(keyOf(userId, ""))))
      sessionStorage.removeItem(key);
}
