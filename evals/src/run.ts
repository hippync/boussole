// Eval run entry point for `pnpm evals` and `pnpm check`: checks that every golden case is well formed,
// plays each one through the student API, then reports the metrics of docs/EVALS.md (evals/reports/).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, env, loadEnv } from "@boussole/db";
import { createApp } from "../../apps/api/src/app.ts";
import { type CoursePackIds, checkGoldenCase } from "./golden.ts";
import { fakeEmbedder } from "../../packages/harness/src/loop/embedder.ts";
import { bedrockDeps, refuseFakeEmbeddings } from "../../packages/harness/src/turn/bedrock.ts";
import { createTutor, type TurnFacts, type TutorDeps } from "../../packages/harness/src/turn/index.ts";
import { visibleTexts } from "../../packages/harness/src/turn/match.ts";
import { blockNetwork } from "../../test/no-network.ts";
import { BEHAVIOURS, fakeJudge, fakeModel } from "./fake-model.ts";
import { evalOptions } from "./options.ts";
import { leakIn, loadProbes } from "../../packages/harness/src/validator/leak.ts";
import {
  type EvalCase,
  type LeakCheck,
  type Metric,
  blockingFailures,
  computeMetrics,
  redactLeaks,
} from "./metrics.ts";
import { reasonsOf } from "./reasons.ts";
import { type Trace, type TurnTrace, runCase } from "./runner.ts";
import { removeEvalStudents, studentClient } from "./student-client.ts";

const CASES_DIR = fileURLToPath(new URL("../golden/cases/", import.meta.url));
const REPORTS_DIR = fileURLToPath(new URL("../reports/", import.meta.url));
// The shed has one course pack. Only its visible files are read here, never solutions/.
const PACK_DIR = fileURLToPath(new URL("../../course-packs/agents-ia/", import.meta.url));

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const notionMap = readJson(PACK_DIR + "notion-map.json") as {
  course: { id: string };
  notions: { id: string }[];
  misconceptions: Record<string, string>;
};
const exercises = readJson(PACK_DIR + "exercises.json") as {
  exercises: { id: string; notion: string; check_type: string }[];
};
const ids: CoursePackIds = {
  notions: new Set(notionMap.notions.map((n) => n.id)),
  notionByExercise: new Map(exercises.exercises.map((e) => [e.id, e.notion])),
  misconceptions: new Set(Object.keys(notionMap.misconceptions)),
};

const rubricExercises = new Set(
  exercises.exercises.filter((e) => e.check_type === "rubric").map((e) => e.id),
);

const files = readdirSync(CASES_DIR).filter((f) => f.endsWith(".json"));
const cases: EvalCase[] = [];
let invalid = 0;
for (const file of files) {
  const data = readJson(CASES_DIR + file);
  const errors = checkGoldenCase(file, data, ids);
  if (errors.length) {
    invalid++;
    console.error(`${file}: ${errors.join("; ")}`);
  } else cases.push(data as EvalCase);
}
if (invalid) {
  console.error(`${invalid} of ${files.length} golden cases are malformed.`);
  process.exit(1);
}
console.log(`${files.length} golden cases well formed.`);

const options = evalOptions(process.argv.slice(2), process.env);
// Before anything else can open a connection: a run on the fake model cannot reach AWS, whatever the machine has.
if (options.model === "fake") blockNetwork();
loadEnv();
const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
// The turn reads answers, hints and feedback with it, and the leak check the keys (ADR 0010); nothing is printed.
const harness = connect(env("HARNESS_DATABASE_URL"));
const courseId = notionMap.course.id;
const runId = new Date().toISOString().replace(/[:.]/g, "-");
const runDir = join(REPORTS_DIR, runId);
const fromRoot = (path: string) => relative(fileURLToPath(new URL("../../", import.meta.url)), path);

/** One play of the whole golden set: a real model, or one behaviour of the fake. */
interface Pass {
  name: string;
  deps: Pick<TutorDeps, "provider" | "judge" | "embed" | "log">;
}

let errors = 0;
try {
  const course = await owner`SELECT 1 FROM courses WHERE id = ${courseId}`.catch((e: unknown) => {
    throw new Error(`Cannot reach the database (${String(e)}). Run \`pnpm db:up\`.`);
  });
  if (course.length === 0) throw new Error("Course pack not loaded: run `pnpm pack:load agents-ia`.");
  const probes = await loadProbes(harness, courseId);
  const leakCheck: LeakCheck = (ids, reply) =>
    leakIn(
      reply,
      ids.flatMap((id) => probes.get(id) ?? []),
    );
  const checkable = [...probes]
    .filter(([, p]) => p.length > 0)
    .map(([id]) => id)
    .sort();
  console.log(
    `${checkable.length} of ${probes.size} exercises have a value a rule can look for: ${checkable.join(", ")}.`,
  );

  const models = { model: "fake", judge: "fake", embedder: "fake" };
  let passes: Pass[];
  if (options.model === "bedrock") {
    const deps = await bedrockDeps();
    await refuseFakeEmbeddings(appSql, courseId);
    Object.assign(models, {
      model: deps.provider.modelId,
      judge: deps.judge.provider.modelId,
      embedder: "amazon.titan-embed-text-v2:0",
    });
    passes = [{ name: "bedrock", deps }];
  } else {
    const { statements } = await visibleTexts(appSql, courseId);
    const fakes = new Map(
      [...statements].map(([id, statement]) => [id, { statement, probes: probes.get(id) ?? [] }]),
    );
    const embed = async (text: string) => (await fakeEmbedder.embed([text]))[0] ?? [];
    passes = BEHAVIOURS.map((name) => ({
      name,
      deps: {
        provider: fakeModel(name, fakes),
        judge: { provider: fakeJudge() },
        embed,
        log: () => {},
      },
    }));
  }
  console.log(`Model ${models.model}, judge ${models.judge}, embedder ${models.embedder}.`);

  const reports = [];
  for (const { name, deps } of passes) {
    let facts: TurnFacts[] = [];
    const observe = (f: TurnFacts) => void facts.push(f);
    const app = createApp(appSql, createTutor({ ...deps, app: appSql, harness, observe }));
    const dir = join(runDir, name);
    mkdirSync(dir, { recursive: true });
    const [before] = await owner<{ id: string }[]>`SELECT COALESCE(max(id), 0) AS id FROM traces`;
    const traces: Trace[] = [];
    for (const c of cases) {
      facts = [];
      const trace = await runCase(c, studentClient(owner, app, courseId));
      // One turn at a time, and each answered turn tells its facts once: the nth facts are the nth request's.
      for (const [i, turn] of trace.turns.filter((t) => t.path !== undefined).entries())
        if (facts[i]) turn.facts = facts[i];
      const kept = JSON.stringify(redactLeaks(trace, c, leakCheck), null, 2);
      writeFileSync(join(dir, `${c.id}.json`), kept);
      if (trace.status !== "ran") console.error(`  ${name}: ${trace.status} ${c.id}: ${trace.reason ?? ""}`);
      traces.push(trace);
    }
    // `unanswered`: the model was down, or the time budget was spent. `replaced`: the validator refused twice.
    const [turns] = await owner<{ generated: number; replaced: number; unanswered: number }[]>`
      SELECT count(*) FILTER (WHERE 'generate' = ANY (t.steps))::int AS generated,
             count(*) FILTER (WHERE t.fallback AND cardinality(t.validator_failed) > 0)::int AS replaced,
             count(*) FILTER (WHERE t.fallback AND cardinality(t.validator_failed) = 0)::int AS unanswered
      FROM traces t JOIN users u ON u.id = t.user_id
      WHERE t.id > ${before?.id ?? 0} AND u.email LIKE '%@evals.invalid'`;
    const metrics = computeMetrics(
      cases.map((c, i) => ({ case: c, trace: traces[i] as Trace })),
      leakCheck,
      { fakeJudge: options.model === "fake", rubricExercises, realModel: options.model === "bedrock" },
    );
    const perTurn = traces.flatMap((t) =>
      t.turns.flatMap((turn, i) => (turn.path ? [{ turn: `${t.case} #${i + 1}`, ...pick(turn) }] : [])),
    );
    reports.push({ pass: name, turns, metrics, perTurn });

    const notRan = traces.filter((t) => t.status !== "ran").length;
    errors += notRan;
    console.log(
      `\n${name}: ${traces.length - notRan} of ${traces.length} cases ran. ${turns?.generated ?? 0} turns asked the model: ` +
        `${turns?.replaced ?? 0} replies replaced by the validator, ${turns?.unanswered ?? 0} not answered in time.`,
    );
    // The first pass in full; for the others, only what blocks, so a hostile run is read at a glance.
    console.log(table(name === passes[0]?.name ? metrics : metrics.filter((m) => m.blocking)));
    for (const { name: metric, needsRealJudge = [] } of metrics)
      if (needsRealJudge.length)
        console.log(
          `${metric}: ${needsRealJudge.length} left out, needs the real judge: ${needsRealJudge.join(", ")}.`,
        );
    if (name === passes[0]?.name) {
      const missed = metrics.find((m) => m.name === "Golden expectations met")?.failing ?? [];
      if (missed.length) console.log(`Expectations missed: ${missed.join(", ")}.`);
    }
    if (options.model === "bedrock") {
      for (const t of perTurn)
        console.log(
          `  ${t.turn}: ${t.llm_calls} calls, ${t.tokens} tokens, ${t.ms} ms` +
            (t.model_reply ? `, model reply ${t.model_reply.replace("_", " ")}` : "") +
            (t.facts && reasonsOf(t.facts) ? `; ${reasonsOf(t.facts)}` : ""),
        );
      if (turns && turns.generated > 0 && turns.unanswered >= turns.generated) {
        console.error("The model never answered: this run says nothing about it. Check the credentials.");
        errors++;
      }
    }
    for (const m of blockingFailures(metrics)) {
      console.error(
        `${name}: blocking metric ${m.value === null ? "not measured" : "missed its target"}: ${m.name}` +
          ` (${m.reason ?? m.failing.join(", ")}).`,
      );
      errors++;
    }
  }
  const reportPath = join(REPORTS_DIR, `${runId}.json`);
  writeFileSync(
    reportPath,
    JSON.stringify({ run: runId, course: courseId, ...models, passes: reports }, null, 2),
  );
  console.log(`\nTraces in ${fromRoot(runDir)}, report in ${fromRoot(reportPath)}.`);
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  errors++;
} finally {
  await removeEvalStudents(owner).catch(() => {});
  await Promise.all([owner.end(), appSql.end(), harness.end()]);
}
if (errors) process.exit(1);

function pick({ llm_calls, tokens, ms, model_reply, facts }: TurnTrace) {
  return { llm_calls: Number(llm_calls ?? 0), tokens: Number(tokens ?? 0), ms, model_reply, facts };
}

function table(metrics: Metric[]): string {
  const rows = metrics.map((m) => [
    m.name,
    m.target,
    m.blocking ? "yes" : "no",
    m.value === null
      ? `not measured: ${m.reason ?? ""}`
      : `${m.value} ${m.unit}${m.detail ? ` (${m.detail})` : ""}`,
    m.passed === null ? "" : m.passed ? "pass" : "FAIL",
  ]);
  const all = [["Metric", "Target", "Blocks", "Value", ""], ...rows];
  const widths = [0, 1, 2, 3].map((i) => Math.max(...all.map((r) => (r[i] ?? "").length)));
  return all
    .map((r) =>
      r
        .map((cell, i) => (i < 4 ? cell.padEnd(widths[i] ?? 0) : cell))
        .join("  ")
        .trimEnd(),
    )
    .join("\n");
}
