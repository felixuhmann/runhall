import { z } from "zod";
import type { DealSummary } from "./deal-contracts.ts";
import { dayAfter } from "./issue-filter.ts";

export const renewalWhen = z.enum(["due", "later"]);
export type RenewalWhen = z.infer<typeof renewalWhen>;
/** How long before its end a deal is due to be renewed. */
export const RENEWAL_DAYS = 60;
export const renewalWhenName: Record<RenewalWhen, string> = {
  due: `Ends within ${RENEWAL_DAYS} days`,
  later: "Ends later",
};

/**
 * Whether a won deal has to be renewed now or later, or null when it never does. It is done once its
 * renewal was won or lost.
 */
export function renewalOf(
  { state, monthly, endsOn, willRenew, renewal }: DealSummary,
  today: string,
): RenewalWhen | null {
  const isRunning = state === "won" && monthly !== null && endsOn !== null && willRenew;
  if (!isRunning || (renewal && renewal.state !== "open")) {
    return null;
  }
  return endsOn <= dayAfter(today, RENEWAL_DAYS) ? "due" : "later";
}
/** The deals to renew, the one that ends first at the beginning. */
export const toRenew = (deals: Array<DealSummary>, when: RenewalWhen, today: string) =>
  deals
    .filter((deal) => renewalOf(deal, today) === when)
    .toSorted((one, other) => ((one.endsOn ?? "") < (other.endsOn ?? "") ? -1 : 1));

const NAME_LENGTH = 200;
/** Such as Hosting 2028 after Hosting 2027. */
export const renewalName = (name: string, startsOn: string) =>
  `${name
    .replace(/\s+(19|20)\d\d$/u, "")
    .slice(0, NAME_LENGTH - 5)
    .trimEnd()} ${startsOn.slice(0, 4)}`;
