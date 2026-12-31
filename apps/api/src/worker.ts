import { startWorker } from "./app/jobs.ts";
import { runtimeOptions } from "./app/options.ts";
import { dockerClient } from "./platform/docker.ts";
import { readEnv } from "./platform/env.ts";

const env = readEnv(process.env);
const docker = env.DOCKER_SOCKET ? dockerClient(env.DOCKER_SOCKET) : null;
const options = runtimeOptions(env);
// Loads the model, so that a missing one shows now.
await options.embed("Ready");
const stop = await startWorker(options, docker);
console.info("Worker ready");

process.once("SIGINT", () => void stop());
process.once("SIGTERM", () => void stop());
