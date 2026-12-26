import { enterAs } from "../src/services/gate.ts";
import { closeRuntime, createRuntime } from "../src/services/runtime.ts";
import type { RuntimeOptions } from "../src/services/runtime.ts";
import { callTool, prepareCall } from "../src/services/tool-accounts.ts";
import type { AgentWork } from "../src/services/tool-accounts.ts";

/** Stands in for the worker until calls have a run and a send transaction. */
export function openToolCaller(options: RuntimeOptions) {
  const runtime = createRuntime(options);
  return {
    prepare: (work: AgentWork, name: string) =>
      enterAs(runtime.database, work.workspaceId, work.reader, async ({ records }) => {
        await records.lockShared();
        return prepareCall(records, work, name);
      }),
    call: callTool.bind(null, runtime),
    close: () => closeRuntime(runtime),
  };
}
