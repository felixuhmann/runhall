import { workOnComputers } from "../modules/computers/host.service.ts";
import type { Docker } from "../modules/computers/host.service.ts";
import { workOnDrafts } from "../modules/learning/drafts.service.ts";
import { workOnRuns } from "../modules/runs/runs.service.ts";
import { readPassages } from "../modules/search/passages.service.ts";
import { watchClock } from "../modules/routines/clock.service.ts";
import { closeRuntime, createRuntime } from "./runtime.ts";
import type { RuntimeOptions } from "./runtime.ts";

/** `docker` is null when this installation has none. */
export async function startWorker(options: RuntimeOptions, docker: Docker | null) {
  const runtime = { ...createRuntime(options), docker };
  const { computers } = runtime;
  const listener = await runtime.database.queue.listen();
  await workOnRuns(runtime, listener);
  await workOnDrafts(runtime, listener);
  const stopPassages = readPassages(runtime.database, runtime.embed);
  const stopClock = watchClock(runtime.database);
  const stopComputers =
    docker && computers ? await workOnComputers({ ...runtime, docker, computers }, listener) : null;
  return async () => {
    await Promise.all([listener.stop(), stopPassages(), stopClock(), stopComputers?.()]);
    await closeRuntime(runtime);
  };
}
