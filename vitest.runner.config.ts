import { defineConfig } from "vite-plus";

// Tests of the program for computers. They start the real Claude and Codex, which takes about a minute.
export default defineConfig({
  test: {
    include: ["apps/runner/**/*.test.ts"],
    // As long as in vite.config.ts, for a busy computer.
    testTimeout: 60_000,
    expect: { requireAssertions: true },
  },
});
