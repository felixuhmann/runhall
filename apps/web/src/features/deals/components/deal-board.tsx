import { NO_OWNER, NO_VALUE, formatValue, sumOfDeals } from "@company/shared";
import type { DealLooker, DealStage, DealSummary, SalesField } from "@company/shared";
import { cn } from "cn";
import { Plus } from "lucide-react";
import { Link } from "react-router";
import { Board, BoardColumn } from "@/components/common/board";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DealMenu } from "@/features/deals/components/deal-menu";
import { NextFollowUp } from "@/features/deals/components/next-follow-up";
import type { DealEdits } from "@/features/deals/hooks/use-deal-edit";
import type { DealGroup } from "@/features/deals/hooks/use-deal-list";
import { StageIcon } from "@/features/deals/parts/icons";
import { ShowMore } from "@/features/issues/components/issue-item";
import { formatDay } from "@/features/issues/model/issues";
import { AssigneeIcon } from "@/features/issues/parts/icons";
import { LabelChips } from "@/features/labels/parts/labels";
import { FieldsBelow } from "@/features/sales-fields/parts/fields";
import type { Dragging } from "@/hooks/use-drag";
import { useShell } from "@/hooks/use-shell";
import type { Shown } from "@/hooks/use-shown";

interface Props extends DealEdits {
  stages: Array<DealStage>;
  /** The field that orders the board. Each card shows its value. */
  field: SalesField | null;
  followUps: DealLooker["followUps"];
  drag: Dragging<DealSummary, DealGroup>;
  shown: Shown;
  pathOf: (deal: DealSummary) => string;
  onAdd: (stageId: string) => void;
}

export const DealBoard = ({ groups, ...rest }: Props & { groups: Array<DealGroup> }) => (
  <Board>
    {groups.map((group) =>
      group.stage ? <Column key={group.key} group={group} stage={group.stage} {...rest} /> : null,
    )}
  </Board>
);

function Column({
  group,
  stage: { id, name },
  onAdd,
  ...rest
}: Props & { group: DealGroup; stage: DealStage }) {
  const { currency } = useShell().workspace;
  const { deals, key } = group;
  const { stages, drag, shown } = rest;
  const count = shown.countIn(key);
  const sum = formatValue(sumOfDeals(deals), currency);
  return (
    <BoardColumn
      aria-label={name}
      data-group={key}
      {...drag.group(group)}
      isOver={drag.over?.group === key}
      header={
        <div className="grid shrink-0 px-3 pt-2 pb-1 text-sm">
          <div className="flex h-7 items-center gap-2">
            <StageIcon stages={stages} id={id} />
            <h2 title={name} className="min-w-0 truncate font-medium">
              {name}
            </h2>
            <span className="text-muted-foreground tabular-nums">{deals.length}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              className="-mr-1 ml-auto"
              aria-label={`New deal in ${name}`}
              title={`New deal in ${name}`}
              onClick={() => {
                onAdd(id);
              }}
            >
              <Plus aria-hidden />
            </Button>
          </div>
          <p title={sum} className="h-5 truncate text-muted-foreground tabular-nums">
            {sum === NO_VALUE ? null : sum}
          </p>
        </div>
      }
    >
      <ul className="grid gap-2">
        {deals.slice(0, count).map((deal) => (
          <DealCard key={deal.id} deal={deal} from={key} {...rest} />
        ))}
      </ul>
      {deals.length > count ? (
        <ShowMore
          key={count}
          onMore={() => {
            shown.more(key);
          }}
        />
      ) : null}
    </BoardColumn>
  );
}

function DealCard({
  deal,
  from,
  stages,
  field,
  followUps,
  running,
  drag,
  edit,
  pathOf,
}: Omit<Props, "onAdd" | "shown"> & { deal: DealSummary; from: string }) {
  const { currency } = useShell().workspace;
  const { id, name, company, owner, closesOn, labels } = deal;
  const isBusy = running.has(id);
  const path = pathOf(deal);
  return (
    <li
      data-row={id}
      aria-busy={isBusy}
      {...drag.item(deal, from, location.origin + path)}
      className={cn(
        "group/deal relative rounded-xl has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50",
        (isBusy || drag.dragged === id) && "opacity-50",
      )}
    >
      <Card size="sm">
        <CardContent>
          <div className="absolute top-3 right-11 z-10 flex h-7 items-center opacity-0 group-focus-within/deal:opacity-100 group-hover/deal:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
            <DealMenu deal={deal} stages={stages} path={path} edit={edit} />
          </div>
          {/* The whole card opens the deal. */}
          <Link
            to={path}
            draggable={false}
            title={name}
            className="grid gap-1 outline-none after:absolute after:inset-0"
          >
            <span className="flex h-7 items-center gap-2">
              <span className="mr-9 min-w-0 flex-1 truncate text-muted-foreground">
                {company.name}
              </span>
              <span title={owner?.name ?? NO_OWNER}>
                <AssigneeIcon name={owner?.name} />
              </span>
              <span className="sr-only">{owner?.name ?? NO_OWNER}</span>
            </span>
            <span className="line-clamp-2 wrap-anywhere">{name}</span>
            <span className="wrap-anywhere tabular-nums">{formatValue(deal, currency)}</span>
            {field ? <FieldsBelow fields={[field]} values={deal.fields} /> : null}
            {closesOn || labels.length > 0 ? (
              <span className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
                <LabelChips names={labels.map((label) => label.name)} most={2} />
                {closesOn ? (
                  <span className="shrink-0 text-muted-foreground">
                    Closes {formatDay(closesOn)}
                  </span>
                ) : null}
              </span>
            ) : null}
            <span className="mt-2 flex min-w-0 border-t pt-3">
              <NextFollowUp next={followUps.get(id)?.[0]} />
            </span>
          </Link>
        </CardContent>
      </Card>
    </li>
  );
}
