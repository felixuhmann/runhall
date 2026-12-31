import { defineConfig } from "vite-plus";

// Tests against the PostgreSQL and mail catcher that `pnpm run stack` starts, in databases of their own.
export default defineConfig({
  test: {
    include: ["apps/**/*.db.test.ts", "packages/**/*.db.test.ts", "scripts/**/*.db.test.{ts,mjs}"],
    globalSetup: "scripts/test/db.template.ts",
    setupFiles: "scripts/test/db.setup.ts",
    // On a busy computer a test can take ten times as long. None of them measures speed by this.
    // Dropping a database can pass ten seconds.
    testTimeout: 120_000,
    hookTimeout: 30_000,
    expect: { poll: { timeout: 20_000 } },
    // Most tests of questions wait for a scripted model or a retry, so more than five fit at once.
    maxConcurrency: 12,
  },
});
