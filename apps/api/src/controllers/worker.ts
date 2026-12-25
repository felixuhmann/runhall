import { workOnRuns } from "../services/runs.ts";
import { createRuntime } from "../services/runtime.ts";
import type { RuntimeOptions } from "../services/runtime.ts";

/** Works on runs until the returned function is called, which hands them to other workers. */
export async function startWorker(options: RuntimeOptions) {
  const runtime = createRuntime(options);
  const stopWork = await workOnRuns(runtime);
  return async () => {
    await stopWork();
    await Promise.all([runtime.database.close(), runtime.modelFetch.close()]);
  };
}
