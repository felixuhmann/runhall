import { defineConfig } from "vite-plus";

// Tests against the PostgreSQL and mail catcher that `pnpm run stack` starts, in databases of their own.
export default defineConfig({
  test: {
    include: ["apps/**/*.db.test.ts", "packages/**/*.db.test.ts"],
    globalSetup: "scripts/db-tests.template.mjs",
    setupFiles: "scripts/db-tests.setup.mjs",
    // Tests that repeat a race pass five seconds on a busy computer.
    testTimeout: 20_000,
    // Most tests of questions wait for a scripted model or a retry, so more than five fit at once.
    maxConcurrency: 12,
  },
});
