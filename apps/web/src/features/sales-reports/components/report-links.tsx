import type { SalesReport } from "@company/shared";
import type { ReactNode } from "react";
import { TextLink } from "@/components/common/text-link";
import { countRecords } from "@/features/customers/model/names";
import type { DealAddress } from "@/features/deals/model/address";

export const countDeals = (count: number) => countRecords("deal", count);
export interface ReportPart {
  report: SalesReport;
  /** The list of the deals behind a number, for the same period and owner. */
  listOf: (shown: Partial<DealAddress>) => string;
}

export const ReportLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <TextLink to={to} className="rounded-sm underline underline-offset-4 hover:text-foreground">
    {children}
  </TextLink>
);
/** So many deals, with the way to them unless there are none. */
export const CountedDeals = ({ count, to }: { count: number; to: string }) =>
  count === 0 ? countDeals(0) : <ReportLink to={to}>{countDeals(count)}</ReportLink>;

export const Nothing = ({ children }: { children: string }) => (
  <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>
);
