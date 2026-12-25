// Page addresses, without a library: a table of routes (routes.tsx), a link, and the browser's own history.
import { type ComponentProps, type ReactNode, useSyncExternalStore } from "react";

type Params<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Record<Name, string> & Params<Rest>
  : P extends `${string}:${infer Name}`
    ? Record<Name, string>
    : unknown;

/** Gives the page for a path, or null when the path is not this route's. */
export type Route = (path: string) => { page: ReactNode; kept?: string | undefined } | null;

/**
 * `route("/notions/:id", ({ id }) => ...)`: a `:name` part matches one part of the address, decoded. `kept`: on a page
 * that holds what the student typed or chose, how the expired-session dialog says that it is still there.
 */
export function route<P extends `/${string}`>(
  pattern: P,
  page: (params: Params<P>) => ReactNode,
  kept?: string,
): Route {
  const parts = pattern.split("/");
  return (path) => {
    const given = path.split("/");
    if (given.length !== parts.length) return null;
    const params: Record<string, string> = {};
    for (const [i, part] of parts.entries()) {
      const value = given[i] ?? "";
      if (!part.startsWith(":")) {
        if (part !== value) return null;
        continue;
      }
      const decoded = decode(value);
      if (!decoded) return null;
      params[part.slice(1)] = decoded;
    }
    return { page: page(params as Params<P>), kept };
  };
}

function decode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

const NAVIGATED = "boussole:navigated";

/** Goes to a page of the app. The browser refuses an address on another site. */
export function navigate(to: `/${string}`): void {
  history.pushState(null, "", to);
  window.dispatchEvent(new Event(NAVIGATED));
  window.scrollTo(0, 0);
}

function subscribe(changed: () => void): () => void {
  window.addEventListener("popstate", changed);
  window.addEventListener(NAVIGATED, changed);
  return () => {
    window.removeEventListener("popstate", changed);
    window.removeEventListener(NAVIGATED, changed);
  };
}

/** The current path; the component renders again when it changes. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, () => location.pathname);
}

/** A real link: opening it in a new tab still works. No `target`: a plain click always stays in this tab. */
export function Link({
  to,
  ...rest
}: { to: `/${string}` } & Omit<ComponentProps<"a">, "href" | "onClick" | "target">) {
  return (
    <a
      {...rest}
      href={to}
      onClick={(e) => {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}
