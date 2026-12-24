import { useContext, useEffect, useState } from "react";
import { errorMessage } from "./api.ts";
import { ApiContext, ExpiredContext } from "./session.ts";

export interface Load<T> {
  data: T | null;
  /** Why there is no data. */
  error: string | null;
  retry: () => void;
}

/** Reads a page's data, and reads it again once the student has signed in again. */
export function useLoad<T>(path: `/${string}`): Load<T> {
  const api = useContext(ApiContext);
  const expired = useContext(ExpiredContext);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (expired) return;
    let left = false;
    setError(null);
    void api<T>(path).then((result) => {
      if (left) return;
      // After a failure, what is already on screen stays there.
      if (result.ok) setData(result.data);
      setError(result.ok ? null : result.error);
    });
    return () => void (left = true);
  }, [api, path, tries, expired]);
  return { data, error, retry: () => setTries(tries + 1) };
}

/** In place of the page while its data is missing. */
export function Waiting({ loads }: { loads: Load<unknown>[] }) {
  const failed = loads.filter((l) => l.error !== null);
  const error = failed[0]?.error;
  if (!error)
    return (
      <p className="notice" role="status">
        Chargement…
      </p>
    );
  return (
    <>
      <p role="alert">{errorMessage(error)}</p>
      <div>
        <button className="primary" onClick={() => failed.forEach((l) => l.retry())}>
          Réessayer
        </button>
      </div>
    </>
  );
}
