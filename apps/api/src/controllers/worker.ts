import { workOnComputers } from "../services/computer-host.ts";
import type { Docker } from "../services/computer-host.ts";
import { workOnDrafts } from "../services/drafts.ts";
import { workOnRuns } from "../services/runs.ts";
import { readPassages } from "../services/passages.ts";
import { watchClock } from "../services/routine-clock.ts";
import { closeRuntime, createRuntime } from "../services/runtime.ts";
import type { RuntimeOptions } from "../services/runtime.ts";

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
