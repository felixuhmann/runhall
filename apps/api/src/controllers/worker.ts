import { workOnRuns } from "../services/runs.ts";
import { createRuntime } from "../services/runtime.ts";
import type { RuntimeOptions } from "../services/runtime.ts";

export async function startWorker(options: RuntimeOptions) {
  const runtime = createRuntime(options);
  const stopWork = await workOnRuns(runtime);
  return async () => {
    await stopWork();
    await Promise.all([runtime.database.close(), runtime.modelFetch.close()]);
  };
}
