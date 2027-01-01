import type { ProblemCode } from "@company/shared";
import { ErrorText } from "@/components/common/feedback";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

const refusals: Partial<Record<ProblemCode, string>> = {
  already_created: "An earlier try already sent something else. Sending now adds this too.",
  changed_elsewhere:
    "Another window already picked a model for this thread. Sending now uses that one.",
  skill_gone:
    "A skill in this message is archived or no longer available. Sending now goes without it.",
};

/** Why a message did not arrive, and what to do about it. */
export function SendFailed({ error }: { error: Error }) {
  const code = codeOf(error);
  return <ErrorText>{(code && refusals[code]) ?? explain(error)}</ErrorText>;
}
