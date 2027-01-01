import { dealStateName, formatValue } from "@company/shared";
import type {
  ChangeDealInput,
  Currency,
  DealLooker,
  DealStage,
  DealSummary,
  SalesField,
} from "@company/shared";
import type { ReactNode } from "react";
import { NameCell } from "@/components/common/name-cell";
import { DayPicker } from "@/components/common/picker";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DealMenu } from "@/features/deals/components/deal-menu";
import { NextFollowUp } from "@/features/deals/components/next-follow-up";
import type { DealEdits } from "@/features/deals/hooks/use-deal-edit";
import { StateIcon } from "@/features/deals/parts/icons";
import { StagePicker } from "@/features/deals/parts/stage-picker";
import { LabelChips } from "@/features/labels/parts/label-chips";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import {
  FieldCell,
  FieldCells,
  FieldHeads,
  FieldsBelow,
} from "@/features/sales-fields/parts/fields";
import { useShell } from "@/hooks/use-shell";
import { formatDay } from "@/lib/format/time";
import { AmountPicker } from "./amount-picker.tsx";

interface Props extends DealEdits {
  stages: Array<DealStage>;
  /** Those that the table shows. */
  fields: Array<SalesField>;
  followUps: DealLooker["followUps"];
  pathOf: (deal: DealSummary) => string;
  /** On the page of a company nobody has to read who the customer is. */
  isOfCompany?: boolean;
}

/** Each property changes right in its row. What finds no column stands below the name. */
export const DealTable = ({ deals, ...rest }: Props & { deals: Array<DealSummary> }) => (
  <div data-group="table" className="@container">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-full">Name</TableHead>
          <TableHead>
            <span className="pl-3">Stage</span>
          </TableHead>
          <TableHead className="hidden @2xl:table-cell">
            <span className="pl-3">Once</span>
          </TableHead>
          <TableHead className="hidden @2xl:table-cell">
            <span className="pl-3">Monthly</span>
          </TableHead>
          <TableHead className="hidden @4xl:table-cell">
            <span className="pl-3">Closes</span>
          </TableHead>
          <TableHead className="hidden @4xl:table-cell">
            <span className="pl-3">Owner</span>
          </TableHead>
          <TableHead className="hidden @4xl:table-cell">Follow-up</TableHead>
          <FieldHeads isInset fields={rest.fields} />
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {deals.map((deal) => (
          <DealRow key={deal.id} deal={deal} {...rest} />
        ))}
      </TableBody>
    </Table>
  </div>
);

/** What finds no column on a narrow screen. */
function below({ state, closedOn, closesOn, owner, ...deal }: DealSummary, currency: Currency) {
  const closing = closesOn ? [`closes ${formatDay(closesOn)}`] : [];
  return [
    formatValue(deal, currency),
    ...(closedOn ? [`${state} on ${formatDay(closedOn)}`] : closing),
    ...(owner ? [owner.name] : []),
  ].join(" · ");
}

/** The name, with what tells the deal apart. `next` is its next follow-up. */
function DealName({
  deal,
  fields,
  path,
  isBusy,
  isOfCompany,
  next,
}: Pick<Props, "fields" | "isOfCompany"> & {
  deal: DealSummary;
  path: string;
  isBusy: boolean;
  next: ReactNode;
}) {
  const { currency } = useShell().workspace;
  const { name, company, labels } = deal;
  return (
    <NameCell to={path} name={name} isBusy={isBusy}>
      <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        {isOfCompany ? null : (
          <span title={company.name} className="truncate">
            {company.name}
          </span>
        )}
        {labels.length > 0 ? (
          <span className="hidden min-w-0 gap-1 @2xl:flex">
            <LabelChips names={labels.map((label) => label.name)} most={2} />
          </span>
        ) : null}
      </span>
      <p className="text-xs wrap-anywhere whitespace-normal text-muted-foreground @2xl:hidden">
        {below(deal, currency)}
      </p>
      <div className="mt-1 flex min-w-0 text-xs @4xl:hidden">{next}</div>
      <FieldsBelow fields={fields} values={deal.fields} />
    </NameCell>
  );
}

function DealRow({
  deal,
  stages,
  fields,
  followUps,
  running,
  edit,
  pathOf,
  isOfCompany = false,
}: Props & { deal: DealSummary }) {
  const { id, stage, state, once, monthly, closesOn, closedOn, owner } = deal;
  const isOpen = state === "open";
  const isBusy = running.has(id);
  const followUp = followUps.get(id)?.[0];
  const next = isOpen || followUp ? <NextFollowUp next={followUp} /> : null;
  const path = pathOf(deal);
  const change = (input: ChangeDealInput) => void edit(deal, input);
  return (
    <TableRow data-row={id} aria-busy={isBusy}>
      <DealName
        deal={deal}
        fields={fields}
        path={path}
        isBusy={isBusy}
        isOfCompany={isOfCompany}
        next={next}
      />
      <TableCell className="max-w-40">
        {isOpen ? (
          <StagePicker
            isPlain
            stages={stages}
            value={stage.id}
            onChange={(to, from) => {
              change({ property: "stage", from, to });
            }}
          />
        ) : (
          <span className="flex items-center gap-1.5 px-2.5">
            <StateIcon state={state} />
            {dealStateName[state]}
          </span>
        )}
      </TableCell>
      <TableCell className="hidden @2xl:table-cell">
        <AmountPicker
          isPlain
          label="Once"
          value={once}
          onChange={(to, from) => {
            change({ property: "once", from, to });
          }}
        />
      </TableCell>
      <TableCell className="hidden @2xl:table-cell">
        <AmountPicker
          isPlain
          label="Monthly"
          value={monthly}
          onChange={(to, from) => {
            change({ property: "monthly", from, to });
          }}
        />
      </TableCell>
      <TableCell className="hidden @4xl:table-cell">
        {closedOn ? (
          <span className="px-2.5">{formatDay(closedOn, true)}</span>
        ) : (
          <DayPicker
            isPlain
            label="Closing"
            value={closesOn}
            onChange={(to, from) => {
              change({ property: "closesOn", from, to });
            }}
          />
        )}
      </TableCell>
      <TableCell className="hidden max-w-44 @4xl:table-cell">
        <OwnerPicker
          isPlain
          value={owner?.userId ?? null}
          former={owner}
          onChange={(to, from) => {
            change({ property: "owner", from, to });
          }}
        />
      </TableCell>
      <TableCell className="hidden max-w-60 @4xl:table-cell">
        <div className="flex min-w-0">{next}</div>
      </TableCell>
      <FieldCells fields={fields}>
        {(field) => <FieldCell field={field} values={deal.fields} onChange={change} />}
      </FieldCells>
      <TableCell>
        <DealMenu deal={deal} stages={stages} path={path} edit={edit} />
      </TableCell>
    </TableRow>
  );
}
