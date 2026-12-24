// The API of `pnpm dev:fake`: fake model, judge and embedder, and the barriers that keep it on this machine. Nothing
// in apps/api/src may reach this file: a dependency rule checks it (api-cannot-import-evals).
import { connect } from "@boussole/db";
import { serve, type ServerType } from "@hono/node-server";
import { fakeJudge } from "../../../evals/src/fake-model.ts";
import { createQuiz } from "../../../packages/harness/src/checks/quiz.ts";
import { fakeEmbedder } from "../../../packages/harness/src/loop/embedder.ts";
import { answeringProvider } from "../../../packages/harness/src/loop/provider.ts";
import { createTutor, type TutorDeps } from "../../../packages/harness/src/turn/index.ts";
import { blockNetwork } from "../../../test/no-network.ts";
import { createApp } from "../src/app.ts";

// No word of the course: the validator could take it for a piece of an answer.
export const FAKE_PHRASING =
  "[Réponse factice] Relis l'énoncé étape par étape. Qu'est-ce qui te fait penser ça ?";

type Vars = Record<string, string | undefined>;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

/** Throws outside development, and when a database is not on this machine. Never quotes a URL: it holds a password. */
export function refuseUnsafe(vars: Vars): void {
  if (![undefined, "development", "test"].includes(vars.NODE_ENV))
    throw new Error("The fake model runs in development only: unset NODE_ENV.");
  for (const name of ["APP_DATABASE_URL", "HARNESS_DATABASE_URL"])
    if (!vars[name] || !hostsOf(vars[name]).every((host) => LOCAL_HOSTS.includes(host)))
      throw new Error(`The fake model needs a database on this machine: check ${name}.`);
}

/** The hosts the database client would really use, `?host=` included. Opens no connection. */
function hostsOf(url: string): string[] {
  try {
    return connect(url).options.host;
  } catch {
    return ["unreadable"];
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

/** Every barrier is here, so the tests see one go missing. `PORT` 0 picks a free port. */
export async function startFakeApi(vars: Vars): Promise<{ server: ServerType; stop: () => Promise<void> }> {
  refuseUnsafe(vars);
  blockNetwork();
  const app = connect(vars.APP_DATABASE_URL as string);
  const harness = connect(vars.HARNESS_DATABASE_URL as string);
  const { fetch } = createApp(
    app,
    createTutor({ ...fakeDeps(), app, harness }),
    createQuiz({ app, harness }),
  );
  const server = await new Promise<ServerType>((listening) => {
    const s = serve({ fetch, port: Number(vars.PORT ?? 3000), hostname: "127.0.0.1" }, () => listening(s));
  });
  const stop = async () => {
    await new Promise((closed) => server.close(closed));
    await Promise.all([app.end(), harness.end()]);
  };
  return { server, stop };
}
