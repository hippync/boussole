// Eval run entry point for `pnpm evals` and `pnpm check`.
// Phase 1 placeholder: the runner and the metric report arrive in Phase 3 (docs/ROADMAP.md).
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cases = readdirSync(fileURLToPath(new URL("../golden/cases/", import.meta.url))).filter((f) =>
  f.endsWith(".json"),
);
console.log(`${cases.length} golden cases found; none run. The eval runner arrives in Phase 3.`);
