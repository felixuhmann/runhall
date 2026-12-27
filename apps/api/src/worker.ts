import { startWorker } from "./controllers/worker.ts";
import { dockerClient } from "./infra/docker.ts";
import { readEnv } from "./infra/env.ts";
import { runtimeOptions } from "./infra/options.ts";

const env = readEnv(process.env);
const docker = env.DOCKER_SOCKET ? dockerClient(env.DOCKER_SOCKET) : null;
const options = runtimeOptions(env);
// Loads the model, so that a missing one shows now.
await options.embed("Ready");
const stop = await startWorker(options, docker);
console.info("Worker ready");

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
