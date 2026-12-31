import type { Signer } from "../../database/actors.ts";
import type { ChangedCustomer } from "../customers/customers.schemas.ts";
import type { ChangedIssue } from "../issues/issues.schemas.ts";
import type { ChangedProject } from "../projects/projects.schemas.ts";
import type { Approvable, Call, Knowing, Outcome } from "./tool.ts";
import { ended } from "./wording.text.ts";

export const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });
export const refused = (why: string) => `${ended(why)} Nothing was saved.`;
/** For a tool that would have changed more than one thing, or something that has no text. */
export const unchanged = (why: string) => `${ended(why)} Nothing was changed.`;
export const saved = (output: ChangedCustomer | ChangedIssue | ChangedProject): Outcome => ({
  output,
  isDone: true,
});

export const refusal = (output: string): Outcome => ({ output, isDone: false });

/** For a tool that looks at everything once, for its card and for what it then does. */
export const prepared = <Input, Brought = null>(
  prepare: Knowing<Input, Brought, Approvable | string>,
) => ({
  card: prepare,
  run: async (call: Call, input: Input, brought: Brought): Promise<Outcome> => {
    const found = await prepare(call, input, brought);
    return typeof found === "string" ? refusal(found) : found.run();
  },
});
