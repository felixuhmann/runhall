import { defineConfig } from "vite-plus";
import { lint, shadcn } from "./scripts/lint/config.ts";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  fmt: {
    // Blank lines between groups would change nearly every file.
    sortImports: { newlinesBetween: false },
    sortTailwindcss: { stylesheet: "./apps/web/src/index.css", functions: ["cn", "cva"] },
    ignorePatterns: [
      "**/dist/**",
      "**/generated/**",
      "pnpm-lock.yaml",
      "docs/CATALOG.md",
      "docs/PRODUCT.md",
      "design/Runhall.html",
      // Written by fallow.
      ".fallow-baseline.json",
      // Compared word for word with what the code gives.
      "apps/api/test/pins/**",
      ...shadcn,
    ],
  },
  lint: {
    ...lint,
    // Here and not with the rules, because fallow finds plugins that nothing uses only in this file.
    jsPlugins: [
      ...(lint.jsPlugins ?? []),
      "eslint-plugin-playwright",
      "oxlint-plugin-react-doctor",
      "@shadcn/lint",
      "@tanstack/eslint-plugin-query",
      { name: "regexp", specifier: "eslint-plugin-regexp" },
      "./scripts/lint/runhall.ts",
    ],
  },
  test: {
    // The clock goes on while a test waits for a core, and on a busy computer that can take ten times
    // as long as its work. A test that measures speed counts the time on a core, with threadCpuUsage.
    testTimeout: 60_000,
    // A test that checks nothing fails, also when the check sits in a callback that never ran.
    expect: { requireAssertions: true },
    include: ["apps/**/*.test.ts", "packages/**/*.test.ts", "scripts/**/*.test.ts"],
    exclude: [
      "**/node_modules/**",
      // `pnpm run test:runner` has these.
      "apps/runner/**",
      "**/*.db.test.*",
      "**/*.computer.test.ts",
    ],
  },
});
