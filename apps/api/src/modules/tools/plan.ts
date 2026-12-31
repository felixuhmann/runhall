import { uuid } from "@company/shared";
import type { CustomerKind } from "@company/shared";
import type { Signer } from "../../database/actors.ts";
import { noCustomerCalled } from "../customers/by-name.rules.ts";
import type { ChangedCustomer } from "../customers/customers.schemas.ts";
import type { ChangedIssue } from "../issues/issues.schemas.ts";
import type { ChangedProject } from "../projects/projects.schemas.ts";
import type { Approvable, Call, Outcome, With } from "./tool.ts";
import { ended } from "./wording.text.ts";

/** The company or the contact with this ID, also of one that was merged into it, or why there is none. */
export async function withId<Row extends { trashedAt: Date | null }>(
  records: { now: (id: string) => Promise<Row | undefined> },
  kind: CustomerKind,
  given: string,
): Promise<Row | string> {
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await records.now(id));
  return row && !row.trashedAt ? row : noCustomerCalled(given, kind);
}

export const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });
export const refused = (why: string) => `${ended(why)} Nothing was saved.`;
/** For a tool that would have changed more than one thing, or something that has no text. */
export const unchanged = (why: string) => `${why} Nothing was changed.`;
export const saved = <Output extends ChangedCustomer | ChangedIssue | ChangedProject>(
  output: Output,
): Outcome => ({ output, isDone: true });

export const refusal = (output: string): Outcome => ({ output, isDone: false });

/** For a tool that looks at everything once, for its card and for what it then does. */
export const prepared = <Input>(prepare: With<Input, Approvable | string>) => ({
  card: prepare,
  run: async (call: Call, input: Input): Promise<Outcome> => {
    const found = await prepare(call, input);
    return typeof found === "string" ? refusal(found) : found.run();
  },
});
