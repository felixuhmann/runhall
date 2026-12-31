import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";

/** Copied from shadcn as they are, so that its command line can update them. */
const shadcn = [
  "apps/web/src/components/ui/**",
  "apps/web/src/hooks/use-mobile.ts",
  "apps/web/src/typeset.css",
];

export default defineConfig({
  resolve: { tsconfigPaths: true },
  fmt: {
    ignorePatterns: [
      "**/dist/**",
      "**/generated/**",
      "pnpm-lock.yaml",
      "docs/CATALOG.md",
      "docs/PRODUCT.md",
      "design/Runhall.html",
      // Compared word for word with what the code gives.
      "apps/api/test/pins/**",
      ...shadcn,
    ],
  },
  lint: {
    ...cloudflare,
    options: {
      ...cloudflare.options,
      // `tsc` does that, for each package with its own settings.
      typeCheck: false,
      // An error, once the last of these comments in apps/web/src are gone.
      reportUnusedDisableDirectives: "warn",
    },
    ignorePatterns: [...cloudflare.ignorePatterns, "**/generated/**", "**/dist/**", ...shadcn],
    jsPlugins: [
      ...(cloudflare.jsPlugins ?? []),
      "eslint-plugin-playwright",
      "oxlint-plugin-react-doctor",
      "@shadcn/lint",
    ],
    overrides: [
      ...(cloudflare.overrides ?? []),
      {
        files: ["**/*.test.ts"],
        rules: {
          "vitest/no-disabled-tests": "error",
          "vitest/expect-expect": "error",
          "vitest/no-conditional-expect": "error",
          "vitest/valid-expect": ["error", { maxArgs: 2 }],
        },
      },
      {
        files: ["e2e/**/*.ts"],
        rules: {
          "playwright/missing-playwright-await": "error",
          "playwright/expect-expect": "error",
          "playwright/no-wait-for-timeout": "error",
          "playwright/no-skipped-test": "error",
          "playwright/no-force-option": "error",
          "playwright/no-conditional-in-test": "error",
        },
      },
      {
        files: ["apps/web/**/*.tsx"],
        rules: {
          "jsx-a11y/click-events-have-key-events": "error",
          "jsx-a11y/label-has-associated-control": "error",
          "react-doctor/effect-needs-cleanup": "error",
          "shadcn/no-arbitrary-values": "error",
          "shadcn/no-restyle": ["error", { allow: ["layout", "truncate"] }],
        },
      },
      {
        // The frame, the chat and the editor have a look of their own.
        files: [
          "apps/web/src/components/{shell,chat,editor}/**/*.tsx",
          "apps/web/src/routes/shell.tsx",
        ],
        rules: { "shadcn/no-arbitrary-values": "off", "shadcn/no-restyle": "off" },
      },
    ],
  },
  test: {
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
