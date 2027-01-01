import { RENEWAL_DAYS, dayAfter, formatMoney, renewalWhenName } from "@company/shared";
import type { DealSummary, RenewalWhen } from "@company/shared";
import { cn } from "cn";
import { Ban, SquareArrowOutUpRight } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { NameCell } from "@/components/common/name-cell";
import { RowMenu } from "@/components/common/row-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { describeLastContact } from "@/features/customers/model/wording";
import { customerIcon } from "@/features/customers/parts/icons";
import type { useRenewal } from "@/features/deals/hooks/use-closing";
import { dealPath } from "@/features/deals/model/address";
import { describeEnd } from "@/features/deals/model/wording";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { UNDO_MS } from "@/features/threads/model/threads";
import { useShell, useToday } from "@/hooks/use-shell";
import { formatDay } from "@/lib/format/time";
import { RenewalLink, StartRenewal } from "./renewal.tsx";

export function RenewalPart({
  when,
  deals,
  renewing,
}: {
  when: RenewalWhen;
  deals: Array<DealSummary>;
  renewing: ReturnType<typeof useRenewal>;
}) {
  const { currency } = useShell().workspace;
  const sum = deals.reduce((total, { monthly }) => total + (monthly ?? 0), 0);
  const title = renewalWhenName[when];
  return (
    <section aria-label={title} className="@container">
      <div className="flex flex-wrap items-baseline gap-x-3 px-2 pb-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground tabular-nums">
          {formatMoney(sum, currency)} a month
        </p>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-full">Customer</TableHead>
            <TableHead className="hidden @2xl:table-cell">Monthly</TableHead>
            <TableHead>Ends</TableHead>
            <TableHead className="hidden @4xl:table-cell">Last contact</TableHead>
            <TableHead className="hidden @2xl:table-cell">Owner</TableHead>
            <TableHead className="hidden @xl:table-cell">Renewal</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {deals.map((deal) => (
            <RenewalRow key={deal.id} deal={deal} when={when} renewing={renewing} />
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

/** From here on somebody should talk to the customer soon. */
const NEAR_DAYS = 30;

function RenewalRow({
  deal,
  when,
  renewing,
}: {
  deal: DealSummary;
  when: RenewalWhen;
  renewing: ReturnType<typeof useRenewal>;
}) {
  const { workspace } = useShell();
  const today = useToday();
  const navigate = useNavigate();
  const { id, name, company, monthly, lastContact, owner, renewal } = deal;
  const endsOn = deal.endsOn ?? today;
  const value = formatMoney(monthly ?? 0, workspace.currency);
  const start =
    when === "due" ? (
      <StartRenewal deal={deal} renewal={renewing} />
    ) : (
      <span className="text-muted-foreground">
        Moves up on {formatDay(dayAfter(endsOn, -RENEWAL_DAYS), true)}
      </span>
    );
  const next = renewal ? <RenewalLink renewal={renewal} /> : start;
  return (
    <TableRow data-row={id}>
      <NameCell
        to={dealPath(workspace.id, id, { state: ["won"] })}
        icon={customerIcon.company}
        name={company.name}
        second={name}
      >
        <p className="pl-7 text-xs whitespace-normal text-muted-foreground tabular-nums @2xl:hidden">
          {[`${value} a month`, ...(owner ? [owner.name] : [])].join(" · ")}
        </p>
        <div className="mt-1 flex min-w-0 pl-7 text-xs @xl:hidden">{next}</div>
      </NameCell>
      <TableCell className="hidden @2xl:table-cell">{value}</TableCell>
      <TableCell>
        <span className="grid">
          {formatDay(endsOn, true)}
          <span
            className={cn(
              "text-xs",
              endsOn <= dayAfter(today, NEAR_DAYS) ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {describeEnd(endsOn, today)}
          </span>
        </span>
      </TableCell>
      <TableCell className="hidden @4xl:table-cell">
        <span className={lastContact ? "" : "text-muted-foreground"}>
          {describeLastContact(lastContact, today)}
        </span>
      </TableCell>
      <TableCell className="hidden max-w-44 @2xl:table-cell">
        {owner ? (
          <span className="flex min-w-0 items-center gap-2">
            <AssigneeIcon name={owner.name} />
            <span className="truncate">{owner.name}</span>
          </span>
        ) : null}
      </TableCell>
      <TableCell className="hidden max-w-72 @xl:table-cell">{next}</TableCell>
      <TableCell>
        <RowMenu name={name}>
          <DropdownMenuItem
            onClick={() => void navigate(dealPath(workspace.id, id, { state: ["won"] }))}
          >
            <SquareArrowOutUpRight />
            Open
          </DropdownMenuItem>
          {renewal ? null : (
            <DropdownMenuItem
              onClick={() =>
                void renewing.setWillRenew(deal, false).then((isSaved) => {
                  if (isSaved) {
                    toast(`${name} is no longer among the renewals.`, {
                      duration: UNDO_MS,
                      action: {
                        label: "Undo",
                        onClick: () => void renewing.setWillRenew(deal, true),
                      },
                    });
                  }
                })
              }
            >
              <Ban />
              Will not be renewed
            </DropdownMenuItem>
          )}
        </RowMenu>
      </TableCell>
    </TableRow>
  );
}
