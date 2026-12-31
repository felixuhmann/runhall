import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";

/** Copied from shadcn as they are, so that its command line can update them. */
const shadcn = [
  "apps/web/src/components/ui/**",
  "apps/web/src/hooks/use-mobile.ts",
  "apps/web/src/typeset.css",
];

/** Features whose server calls and mixed files are not split yet. Each split removes its line. */
const unsplit = [
  "account",
  "agents",
  "chat",
  "comments",
  "computers",
  "connections",
  "customers",
  "deals",
  "devices",
  "editor",
  "inbox",
  "issues",
  "labels",
  "models",
  "pages",
  "projects",
  "requests",
  "routines",
  "sales-fields",
  "sales-import",
  "sales-reports",
  "skills",
  "threads",
  "usage",
  "views",
  "workspace",
];

/** What no file of a feature imports. */
const everywhere = [
  {
    regex: "^@/features/[^/]+/screens/[^/]+$",
    message: "A screen is only for the router. Move what others need to parts/ or components/.",
  },
  { regex: String.raw`^\.\./`, message: "Write an import of another folder with @/." },
];
const query = "@tanstack/react-query";
/** A later block replaces the options of an earlier one, so each block names all of them. */
const bans = (
  paths: Array<{ name: string; importNames?: Array<string>; message: string }>,
): ["error", { paths: typeof paths; patterns: typeof everywhere }] => [
  "error",
  { paths, patterns: everywhere },
];

/** The parts of the editor with a look of their own. The other two only place shadcn components. */
const editor = [
  "ask-ai",
  "bubble",
  "draft",
  "drag",
  "find",
  "keys",
  "links",
  "live-link-view",
  "panels",
  "plain-text",
  "rich-text",
  "save-status",
  "slash",
  "text-editor",
  "title-box",
  "toolbar",
].map((name) => `apps/web/src/features/editor/parts/${name}.tsx`);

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
        // The frame, the chat and the editor have a look of their own. A folder stands here only when all
        // of it does, so that no other file loses the rules.
        files: [
          "apps/web/src/app/shell/**/*.tsx",
          "apps/web/src/features/chat/components/**/*.tsx",
          "apps/web/src/features/requests/parts/**/*.tsx",
          "apps/web/src/features/threads/components/**/*.tsx",
          "apps/web/src/components/common/{detail-layout,panel-edge,panel-item,typed-menu}.tsx",
          "apps/web/src/features/inbox/components/inbox-panel.tsx",
          "apps/web/src/features/issues/components/issues-panel.tsx",
          "apps/web/src/features/models/parts/model-picker.tsx",
          "apps/web/src/features/pages/components/page-tree.tsx",
          "apps/web/src/features/projects/components/projects-panel.tsx",
          "apps/web/src/features/threads/parts/{share-dialog,thread-bar}.tsx",
          ...editor,
        ],
        rules: { "shadcn/no-arbitrary-values": "off", "shadcn/no-restyle": "off" },
      },
      {
        files: ["apps/web/src/features/**/*.{ts,tsx}"],
        rules: { "no-restricted-imports": bans([]) },
      },
      {
        // The interface says what it needs. Only api/ knows how the server and the cache work.
        files: ["apps/web/src/features/*/{screens,components,hooks,parts}/**/*.{ts,tsx}"],
        rules: {
          "no-restricted-imports": bans([
            {
              name: "@/lib/api/call",
              importNames: ["call"],
              message: "Put the request in api/ of the feature.",
            },
            {
              name: query,
              importNames: ["useMutation", "useQueryClient"],
              message: "Put the change in api/ of the feature.",
            },
          ]),
        },
      },
      {
        files: ["apps/web/src/features/*/api/**/*.ts"],
        rules: {
          "no-restricted-imports": bans([
            { name: "sonner", message: "Whoever asks for the change says what came of it." },
            {
              name: "react-router",
              importNames: ["useNavigate"],
              message: "Whoever asks for the change decides where to go next.",
            },
          ]),
        },
      },
      {
        files: ["apps/web/src/features/*/model/**/*.ts"],
        rules: {
          "no-restricted-imports": bans([
            ...["react", "react-router", query, "sonner"].map((name) => ({
              name,
              message: "model/ holds plain functions.",
            })),
            {
              name: "nuqs",
              importNames: ["useQueryState", "useQueryStates"],
              message: "Hooks of the address belong in hooks/ or parts/.",
            },
          ]),
        },
      },
      {
        files: unsplit.map((feature) => `apps/web/src/features/${feature}/**/*.{ts,tsx}`),
        rules: { "no-restricted-imports": bans([]) },
      },
      {
        files: [
          // Until step shared-ui: each uses a part of another screen.
          "apps/web/src/features/account/screens/sign-in.tsx",
          "apps/web/src/features/agents/components/tool-list.tsx",
          "apps/web/src/features/pages/screens/page-history.tsx",
          "apps/web/src/features/projects/screens/project.tsx",
          // Stays: the example file is a test of the shared package.
          "apps/web/src/features/sales-import/model/sales-export.test.ts",
        ],
        rules: { "no-restricted-imports": "off" },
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
