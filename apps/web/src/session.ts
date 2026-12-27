import { createContext } from "react";
import { type Result, UNREACHABLE } from "./api.ts";

/**
 * How a page calls the API: GET without a body, POST with one. Tied to the account whose page it is: nothing is sent
 * once that page is gone or another account is open. A 401 opens the sign-in dialog.
 */
export type Api = <T = unknown>(path: `/${string}`, body?: unknown, limitMs?: number) => Promise<Result<T>>;

export const ApiContext = createContext<Api>(() => Promise.resolve({ ok: false, error: UNREACHABLE }));

/** Signs the student out. Gives the error code when it failed: the session is then still open. */
export type SignOut = () => Promise<string | null>;

export const SignOutContext = createContext<SignOut>(() => Promise.resolve(null));

/** The account whose page is on screen. */
export const UserContext = createContext("");

/** True while the sign-in dialog is open over the page. */
export const ExpiredContext = createContext(false);

/** Tells the sign-in dialog that the page on screen holds nothing of the student's, whatever its address. */
export const NothingKeptContext = createContext<(nothing: boolean) => void>(() => {});
