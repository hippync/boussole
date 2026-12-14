import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "apps/*/test/**/*.test.ts",
      "packages/*/test/**/*.test.ts",
      "evals/test/**/*.test.ts",
      "test/**/*.test.ts",
      "scripts/test/**/*.test.ts",
    ],
    // DB tests share one database; run files one at a time.
    fileParallelism: false,
    globalSetup: ["test/global-setup.ts"],
    setupFiles: ["test/setup.ts"],
  },
});
