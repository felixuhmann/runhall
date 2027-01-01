import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import type { OxlintConfig, OxlintOverride } from "vite-plus/lint";
import { more, playwright, reactDoctor, reactDoctorAnywhere } from "./rules.ts";

/** Copied from shadcn as they are, so that its command line can update them. */
export const shadcn = [
  "apps/web/src/components/ui/**",
  "apps/web/src/hooks/use-mobile.ts",
  "apps/web/src/typeset.css",
];

/**
 * Features where something beside api/ still works with the cache, or model/ still holds hooks and
 * components. Each split removes its line.
 */
const unsplit = ["chat"];

const sources = ["apps/{api,runner,web}/src/**/*.{ts,tsx}", "packages/*/src/**/*.ts"];

/** The limits come here with the last splits of the web app. */
const unlimited = ["features/requests"].map((folder) => `apps/web/src/${folder}/**`);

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
  patterns: typeof everywhere = [],
): ["error", { paths: typeof paths; patterns: typeof everywhere }] => [
  "error",
  { paths, patterns: [...everywhere, ...patterns] },
];
/** Only api/ knows what the server is asked. Also finds a path with an ending or a relative one. */
const calls = [
  {
    regex: String.raw`(^|/)api/(call|send-and-show)(\.\w+)?$`,
    message: "Put the request in api/ of the feature.",
  },
];
/** For what shows something or helps with it. */
const server = [
  {
    name: query,
    importNames: ["useMutation", "useQueryClient"],
    message: "Put the change in api/ of the feature.",
  },
];
/** For hooks. */
const shown = [
  {
    regex: "^@/features/[^/]+/(components|screens)/",
    message: "A hook knows nothing of who uses it. Take what it needs as a parameter.",
  },
];

/** The parts of the editor with a look of their own. The others only place shadcn components. */
const editor = [
  "ask-ai",
  "bubble",
  "drag",
  "find",
  "outline-panel",
  "proposal",
  "rich-text",
  "toolbar",
  "writing-status",
].map((name) => `apps/web/src/features/editor/parts/${name}.tsx`);

/** These read as text or void in a browser, so a forgotten variable would not be an error. */
const confusing = [
  "close",
  "closed",
  "event",
  "external",
  "find",
  "frames",
  "history",
  "length",
  "name",
  "open",
  "origin",
  "parent",
  "print",
  "screen",
  "scroll",
  "self",
  "status",
  "stop",
  "top",
];

const tests = ["**/*.{test,spec}.{ts,tsx,mjs}", "**/test/**", "e2e/**", "scripts/**"];

/** Where functions stay small and simple. The features of the web app come later. */
const limited = [
  "apps/{api,runner}/src/**",
  "apps/web/src/app/**",
  "apps/web/src/features/threads/**",
  "apps/web/src/features/chat/{api,model,parts,components/messages/work}/**",
  "packages/*/src/**",
];

/** Only for what runs at people, not for its tests. */
const programs: Array<OxlintOverride> = [
  {
    files: ["apps/*/src/**", "packages/*/src/**"],
    excludeFiles: tests,
    rules: {
      "runhall/check-aborted": "error",
      "no-restricted-globals": ["error", ...confusing],
      "no-restricted-properties": [
        "error",
        {
          object: "process",
          property: "env",
          message:
            "Only the files at the start of a program read it. Take the value as a parameter.",
        },
      ],
      // The words "undefined" and "null" do not belong in a text.
      "typescript/restrict-plus-operands": [
        "error",
        {
          allowNumberAndString: true,
          allowAny: true,
          allowBoolean: false,
          allowNullish: false,
          allowRegExp: false,
        },
      ],
      "typescript/restrict-template-expressions": [
        "error",
        {
          allowNumber: true,
          allowAny: true,
          allowBoolean: true,
          allowNullish: false,
          allowRegExp: false,
        },
      ],
    },
  },
  {
    files: limited,
    excludeFiles: tests,
    rules: { "no-nested-ternary": "error" },
  },
  {
    files: [
      "apps/api/src/{index,worker}.ts",
      "apps/runner/src/system/host.ts",
      "packages/computer/src/settings.ts",
    ],
    rules: { "no-restricted-properties": "off" },
  },
  {
    files: limited,
    excludeFiles: tests,
    // A list of cases counts once, because it is one decision however many kinds there are.
    rules: { complexity: ["error", { max: 20, variant: "modified" }] },
  },
  {
    // An error can hold private text. Only this file knows what may be printed.
    files: ["apps/api/src/**"],
    excludeFiles: ["apps/api/src/{index,worker}.ts", "apps/api/src/platform/failure-log.ts"],
    rules: { "no-console": "error" },
  },
  {
    // One file knows how a request is checked and who may send it, so that no route forgets it.
    files: ["apps/api/src/**"],
    excludeFiles: ["apps/api/src/app/handler.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: ["hono/handler", "hono/validator", "hono/factory"].map((name) => ({
            name,
            message: "Take defineHandler from app/handler.ts.",
          })),
        },
      ],
    },
  },
  {
    files: limited,
    // A repository is a list of short queries. Its file has a limit.
    excludeFiles: [...tests, "apps/api/src/modules/**/*.repository.ts"],
    rules: {
      "max-lines-per-function": ["error", { max: 100, skipBlankLines: true, skipComments: true }],
    },
  },
  { files: ["packages/shared/src/index.ts"], rules: { "oxc/no-barrel-file": "off" } },
];

export const lint: OxlintConfig = {
  ...cloudflare,
  // These also check the types, which reaches files that no `tsc` reads. `tsc` still decides.
  options: { ...cloudflare.options, denyWarnings: true },
  categories: { ...cloudflare.categories, correctness: "error" },
  rules: { ...cloudflare.rules, ...more, ...reactDoctorAnywhere },
  settings: { "jsx-a11y": { components: { FieldLabel: "label", Label: "label" } } },
  ignorePatterns: [...cloudflare.ignorePatterns, "**/generated/**", "**/dist/**", ...shadcn],
  overrides: [
    ...(cloudflare.overrides ?? []),
    ...programs,
    {
      files: tests,
      rules: {
        "regexp/no-super-linear-backtracking": "off",
        "typescript/no-base-to-string": "off",
        "typescript/no-explicit-any": "error",
        "typescript/only-throw-error": "error",
        "typescript/restrict-plus-operands": "off",
        "typescript/restrict-template-expressions": "off",
      },
    },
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
        ...playwright,
      },
    },
    {
      files: ["apps/web/src/**/*.{ts,tsx}"],
      rules: {
        ...reactDoctor,
        "runhall/no-lost-callback": "error",
        "runhall/register-in-order": "error",
        "@tanstack/query/exhaustive-deps": "error",
        "@tanstack/query/no-unstable-deps": "error",
        "@tanstack/query/no-rest-destructuring": "error",
        "@tanstack/query/stable-query-client": "error",
        "@tanstack/query/no-unfiltered-cache-subscribe": "error",
        "@tanstack/query/prefer-query-options": "error",
        "shadcn/no-raw-colors": ["error", { scanAllStrings: true }],
        "shadcn/no-unknown-classes": "error",
        "shadcn/require-static-classes": "error",
        "shadcn/no-inline-styles": [
          "error",
          {
            // Where something stands and how big it is can come from a measurement. Its look cannot.
            allow: [
              "left",
              "top",
              "bottom",
              "width",
              "minHeight",
              "maxHeight",
              "maskImage",
              "paddingInlineStart",
            ],
          },
        ],
      },
    },
    {
      // Also of types, because such files can only be understood together.
      files: sources,
      rules: { "import/no-cycle": ["error", { ignoreTypes: false }] },
    },
    {
      files: sources,
      excludeFiles: [...tests, ...unlimited],
      rules: { "max-lines": ["error", { max: 500 }] },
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
      files: ["apps/web/src/**/*.tsx"],
      excludeFiles: [
        "apps/web/src/components/ui/**",
        "apps/web/src/components/common/icon-button.tsx",
      ],
      rules: { "runhall/named-icon": "error" },
    },
    {
      // The frame, the chat and the editor have a look of their own. A folder stands here only when all
      // of it does, so that no other file loses the rules.
      files: [
        "apps/web/src/app/shell/**/*.tsx",
        "apps/web/src/features/chat/components/**/*.tsx",
        "apps/web/src/features/requests/parts/**/*.tsx",
        "apps/web/src/features/threads/components/**/*.tsx",
        "apps/web/src/components/common/{detail-layout,panel-nav,typed-menu}.tsx",
        "apps/web/src/features/inbox/components/inbox-panel.tsx",
        "apps/web/src/features/models/parts/model-picker.tsx",
        "apps/web/src/features/pages/components/page-item.tsx",
        "apps/web/src/features/threads/parts/share/**/*.tsx",
        ...editor,
      ],
      rules: { "shadcn/no-arbitrary-values": "off", "shadcn/no-restyle": "off" },
    },
    {
      files: ["apps/web/src/**/*.{ts,tsx}"],
      excludeFiles: ["apps/web/src/lib/api/**"],
      rules: { "no-restricted-imports": ["error", { patterns: calls }] },
    },
    {
      files: ["apps/web/src/features/**/*.{ts,tsx}"],
      rules: { "no-restricted-imports": bans([], calls) },
    },
    {
      // The interface says what it needs. Only api/ knows how the server and the cache work.
      files: ["apps/web/src/features/*/{screens,components,hooks,parts}/**/*.{ts,tsx}"],
      rules: {
        "no-restricted-imports": bans(server, calls),
      },
    },
    {
      files: ["apps/web/src/features/*/hooks/**/*.{ts,tsx}"],
      rules: { "no-restricted-imports": bans(server, [...calls, ...shown]) },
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
        "no-restricted-imports": bans(
          [
            ...["react", "react-router", query, "sonner"].map((name) => ({
              name,
              message: "model/ holds plain functions.",
            })),
            {
              name: "nuqs",
              importNames: ["useQueryState", "useQueryStates"],
              message: "Hooks of the address belong in hooks/ or parts/.",
            },
          ],
          calls,
        ),
      },
    },
    {
      files: unsplit.map(
        (feature) =>
          `apps/web/src/features/${feature}/{screens,components,hooks,parts,model}/**/*.{ts,tsx}`,
      ),
      rules: { "no-restricted-imports": bans([], calls) },
    },
    {
      files: unsplit.map((feature) => `apps/web/src/features/${feature}/hooks/**/*.{ts,tsx}`),
      rules: { "no-restricted-imports": bans([], [...calls, ...shown]) },
    },
    {
      files: [
        // The example file is a test of the shared package.
        "apps/web/src/features/sales-import/model/sales-export.test.ts",
      ],
      rules: { "no-restricted-imports": "off" },
    },
  ],
};
