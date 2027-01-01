import type { RequestCard } from "@company/shared";

function describeAllowed(
  allowance: RequestCard["allowance"],
  name: string,
  routine: RequestCard["routine"],
) {
  switch (allowance) {
    case "thread":
      return `Allowed${name} for one thread and its tasks`;
    case "routine":
      return `Allowed${name} in the routine${routine ? ` “${routine.name}”` : ""}`;
    case "always":
      return `Always allowed${name}`;
    default:
      return `Allowed once${name}`;
  }
}

/** How a card ended, before the name of who decided. Null while it is open. */
export function outcomeOf({ state, allowance, by, kind, routine }: RequestCard): string | null {
  const name = by ? ` by ${by.name}` : "";
  switch (state) {
    case "open":
      return null;
    case "answered":
      // It also goes back by itself, when the person is gone.
      return kind === "takeover" ? `Taken over${name}, now back with the agent` : `Answered${name}`;
    case "declined":
      return `Not allowed${name}`;
    case "closed":
      return kind === "question" ? "Closed without an answer" : "Closed without a decision";
    case "expired":
      return "Expired";
    case "allowed":
      return describeAllowed(allowance, name, routine);
  }
}

/**
 * What becomes of an allowed call that has no result yet. `waitsFor` is the device that its thread waits
 * for, because nothing happens before that is back.
 */
export function progressOf(
  { state, isDone, mac, agent }: RequestCard,
  waitsFor: string | null,
): { text: string; isBusy: boolean } | null {
  if (state !== "allowed" || isDone !== null) {
    return null;
  }
  if (waitsFor !== null) {
    return { text: `It happens when ${waitsFor} is back.`, isBusy: false };
  }
  return mac === "waiting"
    ? { text: `Waits until ${agent.name} does it`, isBusy: false }
    : { text: "Doing it now", isBusy: true };
}
