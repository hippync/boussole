// pnpm loop:turn [--course <course_id>] [--notion <id>]    (default: the pilot course)
// One hint phrasing turn on Bedrock (ca-central-1), run by hand: needs BEDROCK_MODEL_ID, BEDROCK_JUDGE_MODEL_ID
// and AWS credentials. The reply goes through the validator and its judge.
// Never run by `pnpm check`. The exercise, key, hints and attempt below are made up: nothing is read from the answers
// store. search_notes runs on the course's visible chunks with Titan query embeddings (ADR 0022).
import { parseArgs } from "node:util";
import { connect, env, loadEnv } from "@boussole/db";
import { bedrockProvider, judgeBedrockProvider } from "../packages/harness/src/loop/bedrock.ts";
import { type LoopInput, replyGenerator } from "../packages/harness/src/loop/index.ts";
import { PROMPT_VERSION } from "../packages/harness/src/loop/prompts.ts";
import { visibleChunkIds } from "../packages/harness/src/loop/tools.ts";
import { validateWithRetry } from "../packages/harness/src/validator/run.ts";
import { DEFAULT_LEAK_THRESHOLD } from "../packages/harness/src/validator/validate.ts";
import { titanEmbedder } from "../packages/harness/src/loop/embedder.ts";
import { pilotCourseId } from "./pack/pilot-course.ts";

const { values } = parseArgs({
  options: { course: { type: "string", default: pilotCourseId() }, notion: { type: "string" } },
});

const hints = {
  "1": "Additionne d'abord tout ce qui occupe déjà la fenêtre.",
  "2": "La réponse doit tenir dans ce qui reste une fois le prompt et l'historique comptés.",
  "3": "Variante : avec 10 000 tokens, 2 000 de prompt et 3 000 d'historique, il reste 5 000 tokens.",
};
const input: LoopInput = {
  kind: "phrasing",
  allowedLevel: 1,
  writtenHint: hints["1"],
  statement:
    "Un modèle a une fenêtre de 8 000 tokens. Le prompt système en prend 1 200 et l'historique 5 000. Combien de tokens reste-t-il pour la réponse ?",
  summary: { attempts: 1, hintLevel: 1, misconceptionsSeen: [] },
  attempt: "Il reste 6 800 tokens.",
};
const key = { check_type: "numeric", expected: 1800, tolerance: 0, unit: "tokens" } as const;

loadEnv();
const provider = bedrockProvider();
const judge = { provider: judgeBedrockProvider() };
const app = connect(env("APP_DATABASE_URL"));
try {
  const courseId = values.course;
  const notionId =
    values.notion ??
    (await app<{ id: string }[]>`SELECT id FROM notions WHERE course_id = ${courseId} ORDER BY id LIMIT 1`)[0]
      ?.id;
  if (!notionId) throw new Error(`No notion in course ${courseId}. Run pnpm pack:load first.`);
  const scope = { courseId, notionId };
  const embedder = await titanEmbedder();
  const embed = async (text: string) => (await embedder.embed([text]))[0] ?? [];

  const generator = replyGenerator(input, provider, { app, scope, embed });
  const started = Date.now();
  const result = await validateWithRetry(
    generator.generate,
    {
      allowedLevel: input.allowedLevel,
      writtenHints: hints,
      visibleChunkIds: await visibleChunkIds(app, scope),
      statement: input.statement,
      probes: [],
      leakScore: 0,
      leakThreshold: DEFAULT_LEAK_THRESHOLD,
    },
    { judge, key, studentText: input.attempt },
  );
  console.log(
    JSON.stringify(
      {
        model: provider.modelId,
        promptVersion: PROMPT_VERSION,
        notion: notionId,
        judgeModel: judge.provider.modelId,
        ...generator.usage(),
        judge: result.judge,
        latencyMs: Date.now() - started,
        fallback: result.fallback,
        failed: result.fallback ? result.failed : [],
        reply: result.reply,
      },
      null,
      2,
    ),
  );
} finally {
  await app.end();
}
