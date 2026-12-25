import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
const baseURL = process.env.BASE_URL;
if (!baseURL) {
  throw new Error("BASE_URL is required. Run pnpm run stack first.");
}

export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  use: { ...devices["Desktop Chrome"], baseURL, trace: "retain-on-failure" },
  webServer: {
    command: "pnpm run dev",
    // Answers 401 once both the web server and the API behind it are up.
    url: baseURL + "/api/me",
    reuseExistingServer: !process.env.CI,
    // The default kill leaves the servers under Turbo running for the next run to find.
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
