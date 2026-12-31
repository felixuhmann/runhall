import { uuid } from "@company/shared";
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
/** `made` are the IDs of what is new and has none in the output. */
export const saved = (
  output: ChangedCustomer | ChangedIssue | ChangedProject,
  ...made: Array<string>
): Outcome => ({ output, isDone: true, made });

/**
 * Every ID in what a call is about to change, in its order, for the plan of its card. Give it the
 * changes themselves, with what was there before, because a card says only names. Leave out what gets a
 * new ID each time, or no approved call is ever the same.
 */
export function idsIn(value: unknown): Array<string> {
  if (typeof value === "string") {
    return uuid.safeParse(value).success ? [value] : [];
  }
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(idsIn) : [];
}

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
