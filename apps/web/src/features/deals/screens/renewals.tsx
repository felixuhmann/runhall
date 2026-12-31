import {
  RENEWAL_DAYS,
  dayAfter,
  dealsInOrder,
  formatMoney,
  noDealFilter,
  renewalWhen,
  renewalWhenName,
  toRenew,
} from "@company/shared";
import type { DealFilter, DealSummary, RenewalWhen } from "@company/shared";
import { cn } from "cn";
import { Ban, Layers, ListFilter, Repeat, SquareArrowOutUpRight, X } from "lucide-react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { LinkButton } from "@/components/common/buttons";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { FilterChips, FilterChoices } from "@/components/common/filters";
import { RowMenu } from "@/components/common/row-menu";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { customerViewName, salesPath } from "@/features/customers/model/address";
import { describeLastContact } from "@/features/customers/model/wording";
import { customerField, useOwnerField } from "@/features/customers/parts/filter-fields";
import { customerIcon } from "@/features/customers/parts/icons";
import { RenewalLink, StartRenewal } from "@/features/deals/components/renewal";
import { useRenewal } from "@/features/deals/hooks/use-closing";
import { useDealAddress } from "@/features/deals/hooks/use-deal-address";
import { useDeals } from "@/features/deals/hooks/use-deal-list";
import { dealPath, dealsPath } from "@/features/deals/model/address";
import { describeEnd } from "@/features/deals/model/wording";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { UNDO_MS } from "@/features/threads/model/threads";
import { useShell, useToday } from "@/hooks/use-shell";
import { formatDay } from "@/lib/format/time";

type Field = "owner" | "company";
const none = { owner: [], company: [] };

/** Deals that bring something each month and end. They stand here until someone renews them. */
export function RenewalsScreen() {
  const { me, workspace } = useShell();
  const today = useToday();
  const query = useDeals();
  const { address, change } = useDealAddress();
  const { owner, company } = address;
  const isFiltered = owner.length + company.length > 0;
  const renewing = useRenewal();
  const all = query.data?.deals ?? [];
  const fields = [useOwnerField(all), customerField(all)];
  const set = (field: Field, values: Array<string>) => {
    change({ [field]: values } satisfies Partial<Record<Field, Array<string>>>);
  };
  const filter: DealFilter = { ...noDealFilter, state: ["won"], owner, company };
  const shown = dealsInOrder(all, [filter], "closes", {
    me: me.user.id,
    today,
    followUps: new Map(),
  });
  const parts = renewalWhen.options.map((when) => ({ when, deals: toRenew(shown, when, today) }));
  return (
    <Screen
      isFilled
      title="Renewals"
      trail={[
        { label: "Sales", to: salesPath(workspace.id) },
        { label: customerViewName.deal.all, to: dealsPath(workspace.id) },
      ]}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            <ListFilter aria-hidden data-icon="inline-start" />
            Filter
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <FilterChoices fields={fields} values={address} onChange={set} />
          </DropdownMenuContent>
        </DropdownMenu>
      }
      tools={
        isFiltered ? (
          <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
            <FilterChips fields={fields} values={address} onChange={set} />
            <Button
              variant="ghost"
              size="xs"
              onClick={() => {
                change(none);
              }}
            >
              <X aria-hidden data-icon="inline-start" />
              Clear filters
            </Button>
          </div>
        ) : null
      }
    >
      <Loaded query={query}>
        {() =>
          parts.some(({ deals }) => deals.length > 0) ? (
            <div className="grid h-full content-start gap-8 overflow-y-auto border-t px-4 pt-4 pb-16">
              {parts.map(({ when, deals }) =>
                deals.length > 0 ? (
                  <RenewalPart key={when} when={when} deals={deals} renewing={renewing} />
                ) : null,
              )}
            </div>
          ) : isFiltered ? (
            <EmptyState
              icon={ListFilter}
              title="No renewals match these filters"
              body="Other renewals are hidden by them."
            >
              <Button
                variant="outline"
                onClick={() => {
                  change(none);
                }}
              >
                <X aria-hidden data-icon="inline-start" />
                Clear filters
              </Button>
            </EmptyState>
          ) : (
            <EmptyState
              icon={Repeat}
              title="Nothing to renew"
              body="Won deals with a monthly value and an end show up here."
            >
              <LinkButton
                icon={Layers}
                variant="outline"
                to={dealsPath(workspace.id, { state: ["won"] })}
              >
                Won deals
              </LinkButton>
            </EmptyState>
          )
        }
      </Loaded>
    </Screen>
  );
}

function RenewalPart({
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
  const Icon = customerIcon.company;
  const value = formatMoney(monthly ?? 0, workspace.currency);
  const next = renewal ? (
    <RenewalLink renewal={renewal} />
  ) : when === "due" ? (
    <StartRenewal deal={deal} renewal={renewing} />
  ) : (
    <span className="text-muted-foreground">
      Moves up on {formatDay(dayAfter(endsOn, -RENEWAL_DAYS), true)}
    </span>
  );
  return (
    <TableRow data-row={id}>
      <TableCell className="w-full max-w-0">
        <Link
          to={dealPath(workspace.id, id, { state: ["won"] })}
          title={`${company.name}: ${name}`}
          className="flex min-w-0 items-center gap-3 rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="grid min-w-0">
            <span className="truncate font-medium">{company.name}</span>
            <span className="truncate text-xs text-muted-foreground">{name}</span>
          </span>
        </Link>
        <p className="pl-7 text-xs whitespace-normal text-muted-foreground tabular-nums @2xl:hidden">
          {[`${value} a month`, ...(owner ? [owner.name] : [])].join(" · ")}
        </p>
        <div className="mt-1 flex min-w-0 pl-7 text-xs @xl:hidden">{next}</div>
      </TableCell>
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
