import { expect, it } from "vite-plus/test";
import { handOffs } from "./hand-offs.ts";
import { person } from "./harness.ts";
import { startWorkerProcess } from "./worker-process.ts";

it.runIf(process.env.TASK_SPEED)(
  "delivers two calls per request on three workers",
  { timeout: 180_000 },
  async () => {
    const batch = await handOffs(await person("Mira"), 40);
    await Promise.all(Array.from({ length: 3 }, startWorkerProcess));
    const start = Date.now();
    await batch.start();
    await batch.untilFinished();
    console.info("40 requests, 80 tasks, 3 workers", Date.now() - start, "ms");
    const runs = await batch.check();
    expect(runs.every((run) => run.status === "complete")).toBe(true);
  },
);
