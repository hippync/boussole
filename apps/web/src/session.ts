import { createContext } from "react";

/** Signs the student out. Gives the error code when it failed: the session is then still open. */
export type SignOut = () => Promise<string | null>;

export const SignOutContext = createContext<SignOut>(() => Promise.resolve(null));

/** True while the sign-in dialog is open over the page. */
export const ExpiredContext = createContext(false);
