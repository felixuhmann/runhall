import type { ActivityTarget } from "@company/shared";
import { NO_MODEL } from "@/features/issues/model/wording";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** Why words about an issue, a company or a deal were not saved. */
export function explainComment(error: unknown, what: "issue" | ActivityTarget["kind"]) {
  switch (codeOf(error)) {
    case "not_found":
      return `The ${what} is in Trash or the comment was deleted, so this was not saved. You can still copy your words.`;
    case "invalid":
      return "Someone you mention is no longer here, or is an agent you can’t use, so this was not saved. Take out the name and try again.";
    case "model_removed":
      return NO_MODEL;
    default:
      return explain(error);
  }
}
