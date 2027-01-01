import { NO_OWNER } from "@company/shared";
import type { CompanySummary, LastContact, SalesField } from "@company/shared";
import { TableCell } from "@/components/ui/table";
import { describeLastContact } from "@/features/customers/model/wording";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { useToday } from "@/hooks/use-shell";

export interface CustomerTableProps<Row> {
  rows: Array<Row>;
  /** Those that the table shows. */
  fields: Array<SalesField>;
}

export const Below = ({ children }: { children: string }) => (
  <p className="pl-7 text-xs wrap-anywhere whitespace-normal text-muted-foreground @2xl:hidden">
    {children}
  </p>
);

export const OwnerCell = ({ owner }: Pick<CompanySummary, "owner">) => (
  <TableCell className="hidden @2xl:table-cell">
    <span className="flex items-center gap-2">
      <AssigneeIcon name={owner?.name} />
      <span title={owner?.name} className="max-w-32 truncate">
        {owner?.name ?? NO_OWNER}
      </span>
    </span>
  </TableCell>
);

export const LastContactCell = ({ last }: { last: LastContact | null }) => {
  const today = useToday();
  return (
    <TableCell className="hidden @2xl:table-cell">
      <span className="whitespace-nowrap text-muted-foreground">
        {last ? describeLastContact(last, today) : "–"}
      </span>
    </TableCell>
  );
};
