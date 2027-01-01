import { cn } from "cn";
import { Link } from "react-router";
import { Card, CardContent } from "@/components/ui/card";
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
import { LabelChips } from "@/features/labels/parts/label-chips";

export function IssueCard(props: ItemProps) {
  const { issue, items } = props;
  const { key, assignee, agent, project, deal, labelNames, row, look, link, isSelected } =
    useItem(props);
  return (
    <li
      {...row}
      className={cn(
        look,
        "rounded-xl has-[[data-issue]:focus-visible]:ring-3 has-[[data-issue]:focus-visible]:ring-ring/50",
        isSelected && "ring-2 ring-primary",
      )}
    >
      <Card size="sm">
        <CardContent>
          <div className="absolute top-3 right-11 z-10 flex h-7 items-center gap-1">
            <Select issue={issue} name={key} isSelected={isSelected} items={items} />
            <IssueMenu {...props} name={key} />
          </div>
          {/* The whole card opens the issue. */}
          <Link {...link} className="grid gap-2 outline-none after:absolute after:inset-0">
            <span className="flex h-7 items-center gap-2">
              <span className="text-muted-foreground tabular-nums">{key}</span>
              <span className={cn("flex", items.address.group === "status" && "sr-only")}>
                <Status status={issue.status} />
              </span>
              <span className="ml-auto flex items-center gap-2">
                {agent ? <Agent agent={agent} /> : null}
                <Assignee name={assignee} />
              </span>
            </span>
            <span className="line-clamp-2 wrap-anywhere">{issue.title}</span>
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <Priority priority={issue.priority} />
              <IssueMarks ties={items.ties(issue)} />
              {project ? <Project name={project} /> : null}
              <LabelChips names={labelNames} most={2} />
              {deal ? <Deal name={deal} /> : null}
              <DueDay issue={issue} today={items.looker.today} />
            </span>
          </Link>
        </CardContent>
      </Card>
    </li>
  );
}
