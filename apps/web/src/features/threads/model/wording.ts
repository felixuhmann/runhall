import type { Thread } from "@company/shared";
import { formatUntil } from "@/features/threads/model/snooze";
import { explain } from "@/lib/api/explain";
import { agentsOf, codeOf, peopleOf, requestsOf } from "@/lib/api/refusal";
import { formatNames } from "@/lib/format/names";

/** Why a thread was not renamed, snoozed, settled, reopened or assigned. */
export function explainOrganize(error: unknown): string {
  const agents = agentsOf(error);
  const [person = "This person"] = peopleOf(error);
  switch (codeOf(error)) {
    case "still_working":
      return agents.length > 0
        ? `${formatNames(agents)} still ${agents.length === 1 ? "works" : "work"} in this thread. Settle it when that is done.`
        : explain(error);
    case "request_open": {
      const [first, ...more] = requestsOf(error);
      const others =
        more.length === 1 ? " and 1 more request" : ` and ${more.length} more requests`;
      return first === undefined
        ? explain(error)
        : `Waiting for your answer in “${first}”${more.length > 0 ? others : ""}.`;
    }
    case "not_a_reader":
      return `${person} can no longer open this thread, so its owners stay as they are.`;
    case "changed_elsewhere":
      return "Something happened in this thread since. Have a look at it first.";
    default:
      return explain(error);
  }
}

/** Why a thread was not shared. */
export function explainShare(error: unknown): string {
  switch (codeOf(error)) {
    case undefined:
      return "No answer came, so it may be shared already. Share it again to find out. That makes no second copy.";
    case "changed_elsewhere":
      return "Something here changed since you looked, such as a message, a page or who can read it. Look through it again.";
    case "file_gone":
      return "A chosen file is no longer there. Leave it out and share again.";
    default:
      return explain(error);
  }
}

/** Such as `Owned by you and Jay`. */
export function describeOwners({ owners }: Thread, userId: string): string {
  const others = owners.filter((owner) => owner.userId !== userId).map(({ name }) => name);
  return `Owned by ${formatNames(others.length < owners.length ? ["you", ...others] : others)}`;
}

/** Who put a thread aside, and until when. Null while it is active. */
export function describePlace({ place }: Thread): string | null {
  switch (place.kind) {
    case "active":
      return null;
    case "snoozed":
      return `Snoozed by ${place.by} until ${formatUntil(place.until)}`;
    case "settled":
      return place.by === null ? "Settled after 7 quiet days" : `Settled by ${place.by}`;
  }
}
