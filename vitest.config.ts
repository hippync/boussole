import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // DB tests share one database; run files one at a time.
    fileParallelism: false,
    projects: [
      {
        test: {
          name: "node",
          include: [
            "apps/*/test/**/*.test.ts",
            "packages/*/test/**/*.test.ts",
            "evals/test/**/*.test.ts",
            "test/**/*.test.ts",
            "scripts/test/**/*.test.ts",
            "e2e/test/**/*.test.ts",
          ],
          globalSetup: ["test/global-setup.ts"],
          setupFiles: ["test/setup.ts"],
        },
      },
      {
        // Component tests of the web app: a DOM, no database.
        test: {
          name: "web",
          include: ["apps/web/test/**/*.test.tsx"],
          environment: "happy-dom",
          setupFiles: ["test/setup-web.ts"],
        },
      },
    ],
  },
});
