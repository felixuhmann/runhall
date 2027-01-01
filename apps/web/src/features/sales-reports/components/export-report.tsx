import type { DealSummary, SalesReport } from "@company/shared";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOwnerField } from "@/features/customers/parts/filter-fields";
import { download, reportTable } from "@/features/sales-import/model/sales-export";
import { useShell } from "@/hooks/use-shell";

/** Saves what is shown as a file, which has the days and the owner in its name. */
export function ExportReport({
  report,
  deals,
  owner,
}: {
  report: SalesReport;
  deals: Array<DealSummary>;
  owner: string | null;
}) {
  const { me, workspace } = useShell();
  const { choices, gone } = useOwnerField(deals);
  const { from, to } = report.days;
  const whose =
    owner === "me" ? me.user.name : (choices.find(({ value }) => value === owner)?.name ?? gone);
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        const name = `Reports ${from} to ${to}${owner === null ? "" : ` ${whose}`}`;
        download(name, reportTable(report, workspace.currency));
      }}
    >
      <Download aria-hidden data-icon="inline-start" />
      Export
    </Button>
  );
}
