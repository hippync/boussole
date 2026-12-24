// The dependency rules must fail on a deliberate bad import (ROADMAP Phase 1, ADR 0017).
// Runs the repo's real rules against a throwaway tree, so no bad import ever lands in the source.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { cruise, type ICruiseResult } from "dependency-cruiser";
import { afterAll, expect, it } from "vitest";

const { forbidden, options } = createRequire(import.meta.url)("../../.dependency-cruiser.cjs");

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
file(
  "apps/web/src/Bad.tsx",
  'import type { answerKey } from "../../../packages/harness/src/solutions/index.ts";\nexport const X = (p: { k: typeof answerKey }) => <b>{p.k}</b>;\n',
);
file(
  "apps/web/src/reads-pack.ts",
  'import answers from "../../../course-packs/demo/solutions/answers.json" with { type: "json" };\nexport const x = answers;\n',
);
file("apps/api/src/session.ts", "export type Role = string;\n");
file(
  "apps/web/src/server-type.ts",
  'import type { Role } from "../../api/src/session.ts";\nexport type R = Role;\n',
);
file("apps/web/src/unresolved.ts", 'import { env } from "@boussole/db";\nexport const x = env;\n');
file("apps/web/src/node.ts", 'import { readFileSync } from "node:fs";\nexport const x = readFileSync;\n');
// Every other folder of the repo the web app must not reach.
for (const dir of ["evals", "scripts", "db", "test"]) {
  file(`${dir}/shared.ts`, "export const y = 1;\n");
  file(
    `apps/web/src/from-${dir}.ts`,
    `import { y } from "../../../${dir}/shared.ts";\nexport const x = y;\n`,
  );
}
file("packages/course-pack/src/index.ts", "export const schema = 1;\n");
file("packages/api-types/src/index.ts", "export type Me = string;\n");
file(
  "apps/web/src/ok.ts",
  'import { schema } from "../../../packages/course-pack/src/index.ts";\nimport type { Me } from "../../../packages/api-types/src/index.ts";\nimport type { Other } from "@boussole/api-types";\nexport const x: [number, Me, Other?] = [schema, ""];\n',
);
// The fake model of the eval run, reached through another module.
file("evals/src/fake-model.ts", "export const fake = 1;\n");
file(
  "apps/api/scripts/fake.ts",
  'import { fake } from "../../../evals/src/fake-model.ts";\nexport const x = fake;\n',
);
file("apps/api/src/fallback.ts", 'import { x } from "../scripts/fake.ts";\nexport const y = x;\n');

async function violations(): Promise<Record<string, string[]>> {
  const cwd = process.cwd();
  process.chdir(root);
  try {
    const { output } = await cruise(["apps", "packages"], {
      ruleSet: { forbidden },
      validate: true,
      tsPreCompilationDeps: options.tsPreCompilationDeps,
    });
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
      "web-imports-no-server-code",
    ]),
    "apps/web/src/Bad.tsx": expect.arrayContaining([
      "web-cannot-read-solutions",
      "web-imports-no-server-code",
    ]),
    "apps/web/src/reads-pack.ts": expect.arrayContaining([
      "web-cannot-read-solutions",
      "web-imports-no-server-code",
    ]),
    "apps/web/src/server-type.ts": ["web-imports-no-server-code"],
    "apps/web/src/unresolved.ts": ["web-imports-no-server-code"],
    "apps/web/src/from-evals.ts": ["web-imports-no-server-code"],
    "apps/web/src/from-scripts.ts": ["web-imports-no-server-code"],
    "apps/web/src/from-db.ts": ["web-imports-no-server-code"],
    "apps/web/src/from-test.ts": ["web-imports-no-server-code"],
    "apps/web/src/node.ts": ["web-imports-no-node-builtins"],
    "apps/api/src/fallback.ts": ["api-cannot-import-evals"],
  });
});
