import type { ComputerProblem, Conversation } from "@company/shared";
import { wakeProblems } from "@/features/computers/model/wording";
import { formatAmount } from "@/lib/format/numbers";

/** The same for a command that an agent sent there. */
export const commandProblems: Record<ComputerProblem, string> = {
  ...wakeProblems,
  lost: "The files of this computer are gone, so it stays off. You can start it with an empty home folder in the settings of the agent, under Computer.",
};

export function describeUsed({
  usd,
  tokens,
  isAtLeast,
}: NonNullable<Conversation["run"]["used"]>): string | null {
  if (tokens === 0 && !usd) {
    return isAtLeast ? "The model did not report what this used." : null;
  }
  const amount = usd === null ? formatAmount("tokens", tokens) : formatAmount("usd", usd);
  return `Used ${isAtLeast ? "at least " : ""}${amount}.`;
}
