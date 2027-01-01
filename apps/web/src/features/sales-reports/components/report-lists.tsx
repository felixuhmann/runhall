import {
  closesInWords,
  dealSourceName,
  firstYear,
  formatValue,
  lostReasonName,
} from "@company/shared";
import { useShell } from "@/hooks/use-shell";
import type { ReportPart } from "./report-links.tsx";
import { CountedDeals, countDeals } from "./report-links.tsx";
import { ReportRows } from "./report-rows.tsx";

export function OpenByMonth({ report: { open }, listOf }: ReportPart) {
  const { currency } = useShell().workspace;
  const all = { state: ["open" as const], closed: [] };
  return (
    <ReportRows
      title="Open deals, by expected month"
      note={
        <>
          <CountedDeals count={open.deals} to={listOf(all)} />
          {open.once + open.monthly > 0 ? `, ${formatValue(open, currency)}` : null}
        </>
      }
      nothing="No deal is open now."
      rows={open.months.map(({ closes, deals, once, monthly }) => ({
        key: closes,
        name: closesInWords(closes),
        size: firstYear({ once, monthly }),
        value: {
          text: once + monthly > 0 ? formatValue({ once, monthly }, currency) : countDeals(deals),
          to: listOf({ ...all, closes: [closes] }),
        },
      }))}
    />
  );
}

export const WonBySource = ({ report: { sources }, listOf }: ReportPart) => (
  <ReportRows
    title="Where won deals came from"
    note="Won deals, and how many of all closed ones from there"
    nothing="No deal was won or lost in this period."
    rows={sources.map(({ source, won, closed }) => {
      const from = { source: [source ?? ("none" as const)] };
      return {
        key: source ?? "none",
        name: source ? dealSourceName[source] : "No source",
        size: won,
        value: { text: String(won), to: won > 0 ? listOf({ ...from, state: ["won"] }) : null },
        of: { text: String(closed), to: listOf({ ...from, state: ["won", "lost"] }) },
      };
    })}
  />
);

export const LostByReason = ({ report: { lost, reasons }, listOf }: ReportPart) => (
  <ReportRows
    title="Why we lost"
    note={<CountedDeals count={lost} to={listOf({ state: ["lost"] })} />}
    nothing="No deal was lost in this period."
    rows={reasons.map(({ reason, deals }) => ({
      key: reason,
      name: lostReasonName[reason],
      size: deals,
      value: { text: String(deals), to: listOf({ state: ["lost"], lostReason: [reason] }) },
    }))}
  />
);
