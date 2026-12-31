import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
const { E2E_WEB_PORT } = process.env;
if (!E2E_WEB_PORT) {
  throw new Error("Run pnpm run stack first.");
}
const baseURL = "http://127.0.0.1:" + E2E_WEB_PORT;

// Draws the pictures of `pnpm run screens:record`. Only the web app runs, because every answer of the
// server was kept before.
export default defineConfig({
  testDir: "e2e/screens",
  testMatch: "draw.spec.ts",
  outputDir: "test-results/screens",
  fullyParallel: true,
  workers: 4,
  // On a busy computer a browser sometimes stands still. Then its screens are drawn again.
  timeout: 150_000,
  retries: 2,
  expect: { timeout: 20_000 },
  reporter: "line",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    launchOptions: {
      // Otherwise the edges of an icon depend on which part of the screen was painted again, and on
      // what the computer was doing. A few pixels then differ by a shade that nobody sees.
      args: [
        "--disable-gpu",
        "--disable-partial-raster",
        "--disable-skia-runtime-opts",
        "--disable-low-res-tiling",
        "--num-raster-threads=1",
        "--force-color-profile=srgb",
      ],
    },
  },
  webServer: {
    command: "pnpm --filter @company/web run preview",
    env: { WEB_PORT: E2E_WEB_PORT },
    url: baseURL,
    timeout: 180_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
