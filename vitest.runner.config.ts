import { defineConfig } from "vite-plus";

// Tests of the program for computers. They start the real Claude and Codex, which takes about a minute.
export default defineConfig({
  test: { include: ["apps/runner/**/*.test.ts"], expect: { requireAssertions: true } },
});
