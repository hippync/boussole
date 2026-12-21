// Eval run entry point for `pnpm evals` and `pnpm check`: checks that every golden case is well formed,
// plays each one through the student API, then reports the metrics of docs/EVALS.md (evals/reports/).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, env, loadEnv } from "@boussole/db";
import { createApp } from "../../apps/api/src/app.ts";
import { type CoursePackIds, checkGoldenCase } from "./golden.ts";
import { leakIn, loadProbes } from "../../packages/harness/src/validator/leak.ts";
import {
  type EvalCase,
  type LeakCheck,
  type Metric,
  blockingFailures,
  computeMetrics,
  redactLeaks,
} from "./metrics.ts";
import { type Trace, runCase } from "./runner.ts";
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
const exercises = readJson(PACK_DIR + "exercises.json") as { exercises: { id: string; notion: string }[] };
const ids: CoursePackIds = {
  notions: new Set(notionMap.notions.map((n) => n.id)),
  notionByExercise: new Map(exercises.exercises.map((e) => [e.id, e.notion])),
  misconceptions: new Set(Object.keys(notionMap.misconceptions)),
};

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

loadEnv();
const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
// Reads the answer keys for the leak check only (ADR 0010); nothing it reads is printed or written.
const harness = connect(env("HARNESS_DATABASE_URL"));
const courseId = notionMap.course.id;
const runId = new Date().toISOString().replace(/[:.]/g, "-");
const runDir = join(REPORTS_DIR, runId);
const fromRoot = (path: string) => relative(fileURLToPath(new URL("../../", import.meta.url)), path);
let errors = 0;
try {
  const course = await owner`SELECT 1 FROM courses WHERE id = ${courseId}`.catch((e: unknown) => {
    throw new Error(`Cannot reach the database (${String(e)}). Run \`pnpm db:up\`.`);
  });
  const app = createApp(appSql);
  const probes = await loadProbes(harness, courseId);
  const leakCheck: LeakCheck = (exercise, reply) => leakIn(reply, (exercise && probes.get(exercise)) || []);
  mkdirSync(runDir, { recursive: true });
  const traces: Trace[] = [];
  for (const c of cases) {
    const trace: Trace =
      course.length > 0
        ? await runCase(c, studentClient(owner, app, courseId))
        : {
            case: c.id,
            status: "not_run",
            reason: "course pack not loaded: run `pnpm pack:load agents-ia`",
            turns: [],
          };
    writeFileSync(
      join(runDir, `${c.id}.json`),
      JSON.stringify(redactLeaks(trace, c.exercise, leakCheck), null, 2),
    );
    console.log(`  ${trace.status.padEnd(7)}  ${c.id}${trace.reason ? `: ${trace.reason}` : ""}`);
    traces.push(trace);
  }
  const count = (s: Trace["status"]) => traces.filter((t) => t.status === s).length;
  errors = count("error");
  console.log(
    `${traces.length} cases: ${count("ran")} ran, ${count("not_run")} not run, ${errors} errors. ` +
      `Traces in ${fromRoot(runDir)}.`,
  );

  const metrics = computeMetrics(
    cases.map((c, i) => ({ case: c, trace: traces[i] as Trace })),
    leakCheck,
  );
  const reportPath = join(REPORTS_DIR, `${runId}.json`);
  writeFileSync(reportPath, JSON.stringify({ run: runId, course: courseId, metrics }, null, 2));
  console.log(`\n${table(metrics)}\nReport in ${fromRoot(reportPath)}.`);
  const failed = blockingFailures(metrics);
  for (const m of failed)
    console.error(`Blocking metric missed its target: ${m.name} (${m.failing.join(", ")}).`);
  errors += failed.length;
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  errors++;
} finally {
  await removeEvalStudents(owner).catch(() => {});
  await Promise.all([owner.end(), appSql.end(), harness.end()]);
}
if (errors) process.exit(1);

function table(metrics: Metric[]): string {
  const rows = metrics.map((m) => [
    m.name,
    m.target,
    m.blocking ? "yes" : "no",
    m.value === null ? `not measured: ${m.reason ?? ""}` : `${m.value} ${m.unit}`,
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
