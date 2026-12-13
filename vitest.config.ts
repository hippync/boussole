import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["apps/*/test/**/*.test.ts", "packages/*/test/**/*.test.ts", "test/**/*.test.ts"],
    // DB tests share one database; run files one at a time.
    fileParallelism: false,
    setupFiles: ["test/setup.ts"],
  },
});
