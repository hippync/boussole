// The fake model, judge and embedder of `pnpm dev:fake`. Nothing in apps/api/src may reach this file: a dependency
// rule checks it (api-cannot-import-evals).
import { fakeJudge } from "../../../evals/src/fake-model.ts";
import { fakeEmbedder } from "../../../packages/harness/src/loop/embedder.ts";
import { answeringProvider } from "../../../packages/harness/src/loop/provider.ts";
import type { TutorDeps } from "../../../packages/harness/src/turn/index.ts";

// No word of the course: the validator could take it for a piece of an answer.
export const FAKE_PHRASING =
  "[Réponse factice] Relis l'énoncé étape par étape. Qu'est-ce qui te fait penser ça ?";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** Throws in production, and when a database is not on this machine. Never quotes a URL: it holds a password. */
export function refuseUnsafe(vars: Record<string, string | undefined>): void {
  if (vars.NODE_ENV === "production") throw new Error("The fake model never runs in production.");
  for (const name of ["APP_DATABASE_URL", "HARNESS_DATABASE_URL"]) {
    const url = URL.parse(vars[name] ?? "");
    if (!url || !LOCAL_HOSTS.includes(url.hostname))
      throw new Error(`The fake model needs a database on this machine: check ${name}.`);
  }
}

/** The query vectors are fake too: against a course loaded with Titan, the nearest passage is arbitrary. */
export function fakeDeps(): Pick<TutorDeps, "provider" | "judge" | "embed"> {
  return {
    provider: answeringProvider(() => JSON.stringify({ phrasing: FAKE_PHRASING, chunk_ids: [] })),
    judge: { provider: fakeJudge() },
    embed: async (text) => (await fakeEmbedder.embed([text]))[0] ?? [],
  };
}
