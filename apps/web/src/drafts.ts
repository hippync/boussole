// What the student typed and has not got right yet, in this browser tab only: the server never stores it. It survives a
// reload and a visit to the notion page. When the browser blocks the storage or it is full, there is no saved draft.
const PREFIX = "boussole:draft:";
const keyOf = (userId: string, exerciseId: string) => `${PREFIX}${userId}:${exerciseId}`;

/** Even naming `sessionStorage` throws when the browser blocks it. */
function stored<T>(use: () => T, otherwise: T): T {
  try {
    return use();
  } catch {
    return otherwise;
  }
}

export function readDraft(userId: string, exerciseId: string): string {
  return stored(() => sessionStorage.getItem(keyOf(userId, exerciseId)) ?? "", "");
}

/** An empty text removes the draft. */
export function writeDraft(userId: string, exerciseId: string, text: string): void {
  stored(() => {
    // First, so that an older draft does not stay when there is no room for this one.
    sessionStorage.removeItem(keyOf(userId, exerciseId));
    if (text !== "") sessionStorage.setItem(keyOf(userId, exerciseId), text);
  }, undefined);
}

/** Removes every other account's drafts; all of them with null. */
export function keepDraftsOf(userId: string | null): void {
  stored(() => {
    for (const key of Object.keys(sessionStorage))
      if (key.startsWith(PREFIX) && (userId === null || !key.startsWith(keyOf(userId, ""))))
        sessionStorage.removeItem(key);
  }, undefined);
}
