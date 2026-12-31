import { cn } from "cn";
import { Link } from "react-router";
import { IssueMenu } from "@/features/issues/components/issue-menu";
import {
  Agent,
  Assignee,
  Deal,
  Priority,
  Project,
  Select,
  Status,
} from "@/features/issues/components/item-parts";
import { IssueMarks } from "@/features/issues/components/marks";
import type { ItemProps } from "@/features/issues/hooks/use-item";
import { useItem } from "@/features/issues/hooks/use-item";
import { DueDay } from "@/features/issues/parts/due-day";
import { LabelChips, LabelCount } from "@/features/labels/parts/label-chips";

/** The title comes first. The narrower the list, the less stands beside it. */
export function IssueRow(props: ItemProps) {
  const { issue, items } = props;
  const { key, assignee, agent, project, deal, labelNames, row, look, link, isSelected } =
    useItem(props);
  const { address, looker } = items;
  const due = <DueDay issue={issue} today={looker.today} />;
  return (
    <li
      {...row}
      className={cn(
        look,
        address.fromSales && "@max-2xl/list:h-14",
        "flex h-11 items-center gap-3 pr-2 pl-4 text-sm ring-inset hover:bg-muted/40 has-[[data-issue]:focus-visible]:ring-3 has-[[data-issue]:focus-visible]:ring-ring/50 @max-2xl/list:gap-2",
        isSelected && "bg-muted/60",
      )}
    >
      <Select issue={issue} name={key} isSelected={isSelected} items={items} />
      <Link
        {...link}
        className="flex h-full min-w-0 flex-1 items-center gap-3 outline-none @max-2xl/list:gap-2"
      >
        <Priority priority={issue.priority} />
        <span
          className={cn(
            "min-w-16 shrink-0 text-muted-foreground tabular-nums @max-2xl/list:min-w-0",
            address.fromSales && "@max-2xl/list:hidden",
          )}
        >
          {key}
        </span>
        <Status status={issue.status} />
        <span className="grid min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{issue.title}</span>
            <IssueMarks ties={items.ties(issue)} />
          </span>
          {address.fromSales ? (
            <span className="flex min-w-0 gap-2 text-xs text-muted-foreground @2xl/list:hidden">
              <span className="min-w-0 flex-1 truncate">{deal ? `${key} · ${deal}` : key}</span>
              {due}
            </span>
          ) : null}
        </span>
        {deal ? (
          <span
            className={cn(
              "flex min-w-0 shrink-0 @max-2xl/list:hidden",
              !address.fromSales && "@max-4xl/list:hidden",
            )}
          >
            <Deal name={deal} />
          </span>
        ) : null}
        {project ? (
          <span className="flex min-w-0 shrink-0 @max-4xl/list:hidden">
            <Project name={project} />
          </span>
        ) : null}
        {labelNames.length > 0 ? (
          <>
            <span className="flex min-w-0 shrink-0 gap-1 @max-4xl/list:hidden">
              <LabelChips names={labelNames} most={2} />
            </span>
            <span className="flex @max-2xl/list:hidden @4xl/list:hidden">
              <LabelCount names={labelNames} />
            </span>
          </>
        ) : null}
        {issue.dueOn ? <span className="@max-2xl/list:hidden">{due}</span> : null}
        {agent ? <Agent agent={agent} /> : null}
        <Assignee name={assignee} />
      </Link>
      <IssueMenu {...props} name={key} />
    </li>
  );
}
