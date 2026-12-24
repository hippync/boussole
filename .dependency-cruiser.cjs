/** Dependency rules for Boussole (docs/adr/0010, 0017). Run by `pnpm check`. */
// The answers: the harness's solutions module and every course pack's solutions folder.
const SOLUTIONS = "(^packages/harness/src/solutions|^course-packs/[^/]+/solutions)";
// Everything of the repo but the web app, the course-pack schemas and the API types. "@boussole/": a workspace package
// the web app does not declare, so not resolved to a path.
const SERVER =
  "^(apps/(?!web/)|(packages|@boussole)/(?!(course-pack|api-types)(/|$))|(evals|scripts|db|test|course-packs)/)";

module.exports = {
  forbidden: [
    {
      name: "loop-cannot-read-solutions",
      comment: "The model loop and its tools must never reach the answers store.",
      severity: "error",
      from: { path: "^packages/harness/src/loop" },
      to: { path: SOLUTIONS },
    },
    {
      name: "loop-cannot-reach-judge",
      comment:
        "The judge gets rubrics and keys: the model loop and its tools must never reach it (#47), directly or through another module (validator/run, checks), type imports included.",
      severity: "error",
      from: { path: "^packages/harness/src/loop" },
      to: { path: "^packages/harness/src/validator/judge", reachable: true },
    },
    {
      name: "web-cannot-read-solutions",
      comment: "Nothing in the student app may import answers, hints or feedback.",
      severity: "error",
      from: { path: "^apps/web" },
      to: { path: SOLUTIONS },
    },
    {
      name: "web-imports-no-server-code",
      comment:
        "The student app talks to the server over HTTP only, type imports included. It may import the course-pack schemas and the API types.",
      severity: "error",
      from: { path: "^apps/web" },
      to: { path: SERVER },
    },
    {
      name: "web-imports-no-node-builtins",
      comment: "The student app runs in the browser.",
      severity: "error",
      from: { path: "^apps/web/src" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "api-cannot-import-evals",
      comment: "The fakes live in evals/: the API never serves one, directly or through another module.",
      severity: "error",
      from: { path: "^apps/api/src" },
      to: { path: "^evals/", reachable: true },
    },
    {
      name: "only-harness-reads-solutions",
      comment:
        "Only the checker, the gate, diagnosis, the validator and the harness tests may use the answers.",
      severity: "error",
      from: { pathNot: "^packages/harness/(src/(checks|gate|diagnosis|validator|solutions)|test)" },
      to: { path: SOLUTIONS },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    // Type-only imports count too, for every rule: `import type` from the answers or the judge is still a reach.
    tsPreCompilationDeps: true,
  },
};
