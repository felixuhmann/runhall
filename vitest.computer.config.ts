import { defineConfig } from "vite-plus";

const limits = {
  testTimeout: 60_000,
  hookTimeout: 60_000,
  // Each test has a computer of its own.
  maxConcurrency: 3,
};

// Tests that build the image of an agent's computer and start it in the Docker of this machine.
export default defineConfig({
  test: {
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
    ],
  },
});
