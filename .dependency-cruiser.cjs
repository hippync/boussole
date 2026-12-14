/** Dependency rules for Boussole (docs/adr/0010, 0017). Run by `pnpm check`. */
module.exports = {
  forbidden: [
    {
      name: "loop-cannot-read-solutions",
      comment: "The model loop and its tools must never reach the answers store.",
      severity: "error",
      from: { path: "^packages/harness/src/loop" },
      to: { path: "(^packages/harness/src/solutions|course-packs/[^/]+/solutions)" },
    },
    {
      name: "web-cannot-read-solutions",
      comment: "Nothing in the student app may import answers, hints or feedback.",
      severity: "error",
      from: { path: "^apps/web" },
      to: { path: "(^packages/harness/src/solutions|course-packs/[^/]+/solutions)" },
    },
    {
      name: "only-harness-reads-solutions",
      comment:
        "Only the checker, the gate, diagnosis, the validator and the harness tests may use the solutions module.",
      severity: "error",
      from: { pathNot: "^packages/harness/(src/(checks|gate|diagnosis|validator|solutions)|test)/" },
      to: { path: "^packages/harness/src/solutions" },
    },
  ],
  options: { doNotFollow: { path: "node_modules" }, tsConfig: { fileName: "tsconfig.json" } },
};
