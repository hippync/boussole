// The dependency rules must fail on a deliberate bad import (ROADMAP Phase 1, ADR 0017).
// Runs the repo's real rules against a throwaway tree, so no bad import ever lands in the source.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cruise, type ICruiseResult } from "dependency-cruiser";
import { afterAll, expect, it } from "vitest";

const { forbidden } = createRequire(import.meta.url)("../../.dependency-cruiser.cjs");

const root = mkdtempSync(join(tmpdir(), "boussole-deps-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function file(path: string, body: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
}

file("packages/harness/src/solutions/index.ts", "export const answerKey = 1;\n");
file(
  "packages/harness/src/loop/bad.ts",
  'import { answerKey } from "../solutions/index.ts";\nexport const x = answerKey;\n',
);
file(
  "packages/harness/src/tagger/bad.ts",
  'import { answerKey } from "../solutions/index.ts";\nexport const x = answerKey;\n',
);
file(
  "packages/harness/src/checks/ok.ts",
  'import { answerKey } from "../solutions/index.ts";\nexport const x = answerKey;\n',
);
file(
  "packages/harness/test/checks.test.ts",
  'import { answerKey } from "../src/solutions/index.ts";\nexport const x = answerKey;\n',
);
file("course-packs/demo/solutions/answers.json", "{}\n");
file(
  "packages/harness/src/loop/reads-pack.ts",
  'import answers from "../../../../course-packs/demo/solutions/answers.json" with { type: "json" };\nexport const x = answers;\n',
);
file(
  "apps/api/src/bad.ts",
  'import answers from "../../../course-packs/demo/solutions/answers.json" with { type: "json" };\nexport const x = answers;\n',
);
file(
  "apps/web/src/bad.ts",
  'import { answerKey } from "../../../packages/harness/src/solutions/index.ts";\nexport const x = answerKey;\n',
);

async function violations(): Promise<Record<string, string[]>> {
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const { output } = await cruise(["apps", "packages"], { ruleSet: { forbidden }, validate: true });
    const found: Record<string, string[]> = {};
    for (const v of (output as ICruiseResult).summary.violations) (found[v.from] ??= []).push(v.rule.name);
    return found;
  } finally {
    process.chdir(cwd);
  }
}

it("flags the bad imports and only those", async () => {
  expect(await violations()).toEqual({
    "packages/harness/src/loop/bad.ts": expect.arrayContaining(["loop-cannot-read-solutions"]),
    "packages/harness/src/loop/reads-pack.ts": expect.arrayContaining(["loop-cannot-read-solutions"]),
    "packages/harness/src/tagger/bad.ts": ["only-harness-reads-solutions"],
    "apps/api/src/bad.ts": ["only-harness-reads-solutions"],
    "apps/web/src/bad.ts": expect.arrayContaining([
      "web-cannot-read-solutions",
      "only-harness-reads-solutions",
    ]),
  });
});
