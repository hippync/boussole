/** Dependency rules for Boussole (docs/adr/0010, 0017). Run by `pnpm check`. */
// The answers: the harness's solutions module and every course pack's solutions folder.
const SOLUTIONS = "(^packages/harness/src/solutions|^course-packs/[^/]+/solutions)";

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
