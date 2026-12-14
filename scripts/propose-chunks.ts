// pnpm pack:chunks <pack>
// Proposes course-packs/<pack>/chunks.json from chapitre-pilote.md, by code. Review the file by hand in a PR.
// Once reviewed, chunk IDs are cited elsewhere, so this never overwrites the file: edit it by hand instead.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { proposeChunks } from "@boussole/course-pack";

const pack = process.argv[2];
if (!pack) {
  console.error("Usage: pnpm pack:chunks <pack>");
  process.exit(1);
}
const dir = fileURLToPath(new URL(`../course-packs/${pack}/`, import.meta.url));
if (existsSync(dir + "chunks.json")) {
  console.error(`course-packs/${pack}/chunks.json exists. Edit it by hand, or delete it to propose again.`);
  process.exit(1);
}
const read = (file: string) => readFileSync(dir + file, "utf8");
const { notions } = JSON.parse(read("notion-map.json"));
const { exercises } = JSON.parse(read("exercises.json"));
const chunks = proposeChunks(read("chapitre-pilote.md"), { notions, exercises });
writeFileSync(dir + "chunks.json", JSON.stringify(chunks, null, 2) + "\n");
console.log(`Wrote ${chunks.length} chunks to course-packs/${pack}/chunks.json. Review them before loading.`);
