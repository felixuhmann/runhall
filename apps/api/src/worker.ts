import { startWorker } from "./controllers/worker.ts";
import { readEnv } from "./infra/env.ts";
import { runtimeOptions } from "./infra/options.ts";

const stop = await startWorker(runtimeOptions(readEnv(process.env)));
console.info("Worker ready");

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
