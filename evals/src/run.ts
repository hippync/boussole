// Eval run entry point for `pnpm evals` and `pnpm check`: checks that every golden case is well formed,
// then plays each one through the student API and writes a trace per case to evals/reports/.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, env, loadEnv } from "@boussole/db";
import { createApp } from "../../apps/api/src/app.ts";
import { type CoursePackIds, checkGoldenCase } from "./golden.ts";
import { type GoldenCase, type Trace, runCase } from "./runner.ts";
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
const cases: GoldenCase[] = [];
let invalid = 0;
for (const file of files) {
  const data = readJson(CASES_DIR + file);
  const errors = checkGoldenCase(file, data, ids);
  if (errors.length) {
    invalid++;
    console.error(`${file}: ${errors.join("; ")}`);
  } else cases.push(data as GoldenCase);
}
if (invalid) {
  console.error(`${invalid} of ${files.length} golden cases are malformed.`);
  process.exit(1);
}
console.log(`${files.length} golden cases well formed.`);

loadEnv();
const owner = connect(env("DATABASE_URL"));
const appSql = connect(env("APP_DATABASE_URL"));
const courseId = notionMap.course.id;
const runDir = join(REPORTS_DIR, new Date().toISOString().replace(/[:.]/g, "-"));
let errors = 0;
try {
  const course = await owner`SELECT 1 FROM courses WHERE id = ${courseId}`.catch((e: unknown) => {
    throw new Error(`Cannot reach the database (${String(e)}). Run \`pnpm db:up\`.`);
  });
  const app = createApp(appSql);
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
    writeFileSync(join(runDir, `${c.id}.json`), JSON.stringify(trace, null, 2));
    console.log(`  ${trace.status.padEnd(7)}  ${c.id}${trace.reason ? `: ${trace.reason}` : ""}`);
    traces.push(trace);
  }
  const count = (s: Trace["status"]) => traces.filter((t) => t.status === s).length;
  errors = count("error");
  console.log(
    `${traces.length} cases: ${count("ran")} ran, ${count("not_run")} not run, ${errors} errors. ` +
      `Traces in ${relative(fileURLToPath(new URL("../../", import.meta.url)), runDir)}.`,
  );
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  errors++;
} finally {
  await removeEvalStudents(owner).catch(() => {});
  await Promise.all([owner.end(), appSql.end()]);
}
if (errors) process.exit(1);
