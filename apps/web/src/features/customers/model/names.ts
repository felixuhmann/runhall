import { salesKind } from "@company/shared";
import type { SalesKind } from "@company/shared";
import { formatNames } from "@/lib/format/names";

export const manyCustomers: Record<SalesKind, string> = {
  company: "companies",
  contact: "contacts",
  deal: "deals",
};
export const countRecords = (kind: SalesKind, count: number) =>
  `${count.toLocaleString("en")} ${count === 1 ? kind : manyCustomers[kind]}`;

/** What there is of each kind. */
export type SalesCount = Record<SalesKind, number>;
/** Such as “2 companies, 1 contact, and 3 deals”, without those there are none of. */
export const countCustomers = (counts: Partial<SalesCount>) =>
  formatNames(
    salesKind.options.flatMap((kind) => {
      const count = counts[kind] ?? 0;
      return count === 0 ? [] : [countRecords(kind, count)];
    }),
  );
