import type { CustomerName, IssueFilter, SalesKind } from "@company/shared";
import { isNone, lower } from "../tools/wording.text.ts";

export const noCustomerCalled = (id: string, kind: SalesKind) =>
  `There is no ${kind} with the ID “${id}”. It may be in Trash. Look with ${kind === "deal" ? "find_deals" : "find_customers"}.`;

/** The IDs of these companies, or why one is not there. */
export function filterOfCustomers(
  ids: Array<string>,
  companies: Array<CustomerName>,
): IssueFilter["customer"] | string {
  const unknown = ids.find((id) => !isNone(id) && !companies.some((it) => it.id === lower(id)));
  return unknown === undefined ? ids.map(lower) : noCustomerCalled(unknown, "company");
}
