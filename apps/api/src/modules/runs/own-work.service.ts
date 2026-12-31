import { z } from "zod";
import { connectedResult } from "../connections/connected-tools.text.ts";
import type { Connected } from "../connections/connections.schemas.ts";
import { routineOf } from "../tools/tool.ts";
import type { Call, Outcome } from "../tools/tool.ts";
import { writtenBy } from "../tools/written.rules.ts";

/**
 * Keeps which IDs a call wrote when it works for a routine, so that no look takes that for something new.
 * It commits together with the result of the call.
 */
export async function noteWritten(
  call: Pick<Call, "records" | "job" | "step">,
  {
    connected,
    input,
    answer: { output, made },
  }: {
    connected: Connected | undefined;
    input: unknown;
    answer: Pick<Outcome, "made"> & { output: z.core.util.JSONType };
  },
) {
  if (connected?.readOnly || !(await routineOf(call))) {
    return;
  }
  const said = connected && connectedResult.safeParse(output).data?.text;
  const written = writtenBy(connected?.serverId ?? call.job.workspaceId, {
    input: z.json().parse(input),
    answer: said ?? output,
    made,
  });
  await call.records.watches.note(written, new Date());
}
