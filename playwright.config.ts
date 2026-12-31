import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
const { DATABASE_URL, E2E_API_PORT, E2E_GITHUB_PORT, E2E_MODEL_PORT, E2E_WEB_PORT } = process.env;
if (!DATABASE_URL || !E2E_API_PORT || !E2E_GITHUB_PORT || !E2E_MODEL_PORT || !E2E_WEB_PORT) {
  throw new Error("Run pnpm run stack first.");
}
const baseURL = "http://127.0.0.1:" + E2E_WEB_PORT;
const modelOrigin = "http://127.0.0.1:" + E2E_MODEL_PORT;
const gitHubOrigin = "http://127.0.0.1:" + E2E_GITHUB_PORT;
const database = new URL(DATABASE_URL);
database.pathname = "/runhall_test_e2e";

// Runs its own servers on a new, unclaimed installation, beside the one you develop against.
export default defineConfig({
  testDir: "e2e",
  globalTeardown: "./scripts/test/e2e.teardown.ts",
  fullyParallel: true,
  // The longest journeys take over thirty seconds on the machines of GitHub.
  timeout: 90_000,
  // An answer passes the API, the queue and a worker, which takes a while on a busy computer.
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  use: { ...devices["Desktop Chrome"], baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "claim", testMatch: "installation.spec.ts" },
    {
      name: "journeys",
      testIgnore: ["installation.spec.ts", "speed.spec.ts", "screens/**"],
      dependencies: ["claim"],
    },
    // Only for `pnpm run screens:record`, which draws what this keeps.
    { name: "screens", testMatch: "screens/answers.spec.ts", dependencies: ["claim"] },
    // Runs alone, because everything beside it would slow it down.
    { name: "speed", testMatch: "speed.spec.ts", dependencies: ["claim"] },
  ],
  webServer: [
    {
      command:
        "node scripts/stack/remove-computers.ts && node scripts/fresh-database.mts && pnpm exec turbo run @company/api#dev @company/api#dev:worker @company/web#preview --env-mode=loose",
      env: {
        DATABASE_URL: database.href,
        API_PORT: E2E_API_PORT,
        WEB_PORT: E2E_WEB_PORT,
        BASE_URL: baseURL,
        TEST_TOOL_PORT: E2E_MODEL_PORT,
        PRIVATE_MODEL_ORIGINS: modelOrigin,
        GITHUB_MIRROR: gitHubOrigin,
      },
      // Answers 401 once both the web server and the API behind it are up.
      url: baseURL + "/api/me",
      // The build of the web app takes over a minute on a busy computer.
      timeout: 180_000,
      // The default kill leaves the servers under Turbo running.
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    },
    {
      command: "node apps/api/test/model-server.ts " + E2E_MODEL_PORT,
      url: modelOrigin + "/v1/models",
    },
    {
      command: "node apps/api/test/github-server.ts " + E2E_GITHUB_PORT,
      url: gitHubOrigin,
    },
  ],
});
