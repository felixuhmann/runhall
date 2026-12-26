import { enterAs } from "../services/gate.ts";
import { closeRuntime, createRuntime } from "../services/runtime.ts";
import type { RuntimeOptions } from "../services/runtime.ts";
import { callTool, prepareCall } from "../services/tool-accounts.ts";
import type { AgentWork } from "../services/tool-accounts.ts";

/** Internal worker entry point. The browser never supplies a reader or a send decision. */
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
