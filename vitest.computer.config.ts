import { defineConfig } from "vite-plus";
// fallow-ignore-next-line boundary-violation -- The tests of the API start the image that these build.
import { IMAGE } from "./packages/computer/test/docker-setup.ts";

const limits = {
  testTimeout: 60_000,
  hookTimeout: 60_000,
  // Each test has a computer of its own.
  maxConcurrency: 3,
};

// Tests that build the image of an agent's computer and start it in the Docker of this machine.
export default defineConfig({
  test: {
    // Runs once for both, because they start the same image.
    globalSetup: "packages/computer/test/docker-setup.ts",
    maxWorkers: 2,
    projects: [
      {
        test: {
          ...limits,
          name: "computer",
          include: [
            process.env.MEASURE
              ? "packages/computer/test/measure.ts"
              : "packages/computer/test/*.computer.test.ts",
          ],
        },
      },
      {
        test: {
          ...limits,
          name: "api",
          // These also need the PostgreSQL and mail catcher that `pnpm run stack` starts.
          include: process.env.MEASURE ? [] : ["apps/api/test/*.computer.test.ts"],
          globalSetup: "scripts/test/db.template.ts",
          setupFiles: "scripts/test/computer.setup.ts",
          env: { COMPUTER_IMAGE: IMAGE },
        },
      },
    ],
  },
});
