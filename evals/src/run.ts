// Eval run entry point for `pnpm evals` and `pnpm check`.
// Until the Phase 3 runner (docs/ROADMAP.md), it only checks that every golden case is well formed.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type CoursePackIds, checkGoldenCase } from "./golden.ts";

const CASES_DIR = fileURLToPath(new URL("../golden/cases/", import.meta.url));
// The shed has one course pack. Only its visible files are read here, never solutions/.
const PACK_DIR = fileURLToPath(new URL("../../course-packs/agents-ia/", import.meta.url));

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const notionMap = readJson(PACK_DIR + "notion-map.json") as {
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
let invalid = 0;
for (const file of files) {
  const errors = checkGoldenCase(file, readJson(CASES_DIR + file), ids);
  if (errors.length) {
    invalid++;
    console.error(`${file}: ${errors.join("; ")}`);
  }
}
if (invalid) {
  console.error(`${invalid} of ${files.length} golden cases are malformed.`);
  process.exit(1);
}
console.log(`${files.length} golden cases well formed; none run. The eval runner arrives in Phase 3.`);
