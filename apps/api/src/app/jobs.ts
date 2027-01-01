import { workOnComputers } from "../modules/computers/computers.jobs.ts";
import { workOnDrafts } from "../modules/learning/drafts.jobs.ts";
import { watchClock } from "../modules/routines/clock.service.ts";
import { watchChanges } from "../modules/routines/looks.service.ts";
import { workOnRuns } from "../modules/runs/runs.jobs.ts";
import { readPassages } from "../modules/search/search.jobs.ts";
import type { Docker } from "../platform/docker.ts";
import { closeRuntime, createRuntime } from "./create-runtime.ts";
import type { RuntimeOptions } from "./create-runtime.ts";

/** `docker` is null when this installation has none. */
export async function startWorker(options: RuntimeOptions, docker: Docker | null) {
  const runtime = { ...createRuntime(options), docker };
  const { computers } = runtime;
  const listener = await runtime.database.queue.listen();
  await workOnRuns(runtime, listener);
  await workOnDrafts(runtime, listener);
  const stopPassages = readPassages(runtime.database, runtime.embed);
  const stopClock = watchClock(runtime.database);
  const stopLooks = watchChanges(runtime);
  const stopComputers =
    docker && computers ? await workOnComputers({ ...runtime, docker, computers }, listener) : null;
  return async () => {
    await Promise.all([
      listener.stop(),
      stopPassages(),
      stopClock(),
      stopLooks(),
      stopComputers?.(),
    ]);
    await closeRuntime(runtime);
  };
}
