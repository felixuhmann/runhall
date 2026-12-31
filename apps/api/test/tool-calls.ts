import { closeRuntime, createRuntime } from "../src/app/create-runtime.ts";
import type { RuntimeOptions } from "../src/app/create-runtime.ts";
import { enterAs } from "../src/database/gate.ts";
import { callTool, prepareCall } from "../src/modules/connections/accounts.service.ts";
import type { AgentWork } from "../src/modules/connections/accounts.service.ts";

/** Exercises the gateway separately from the worker and its queue. */
export function openToolCaller(options: RuntimeOptions) {
  const runtime = createRuntime(options);
  return {
    prepare: (work: AgentWork, name: string) =>
      enterAs(runtime.database, work.workspaceId, work.reader, async ({ records }) => {
        return prepareCall(records, work, name);
      }),
    call: (
      work: AgentWork,
      proposal: Parameters<typeof callTool>[2],
      input: Parameters<typeof callTool>[3],
      signal: AbortSignal,
      mark: () => Promise<boolean>,
      progress?: (value: number) => void,
    ) =>
      callTool(
        runtime,
        work,
        proposal,
        input,
        signal,
        (check) =>
          enterAs(
            runtime.database,
            work.workspaceId,
            work.reader,
            async ({ records }) => (await check(records)) && mark(),
          ),
        progress,
      ),
    close: () => closeRuntime(runtime),
  };
}
