import type { Issue, IssueActivity } from "@company/shared";
import { Calendar, Pencil, Plus, Trash2, Undo2, UserMinus, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ThreadLink } from "@/components/author";
import { PriorityIcon, StatusIcon } from "@/components/issues/icons";
import { describeActivity } from "@/lib/issues";
import { formatAgo, formatInstant } from "@/lib/messages";

const icons: Record<Exclude<IssueActivity["kind"], "status" | "priority">, LucideIcon> = {
  created: Plus,
  title: Pencil,
  text: Pencil,
  assignee: UserRound,
  due: Calendar,
  assignee_left: UserMinus,
  trashed: Trash2,
  restored: Undo2,
};

function LineIcon({ line }: { line: IssueActivity }) {
  if (line.kind === "status") {
    return <StatusIcon status={line.to} />;
  }
  if (line.kind === "priority") {
    return <PriorityIcon priority={line.to} />;
  }
  const Icon = icons[line.kind];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

export function Activity({ activity }: Pick<Issue, "activity">) {
  return (
    <section aria-label="Activity" className="grid content-start gap-4">
      <h2 className="font-semibold">Activity</h2>
      <ol className="grid gap-3 text-sm text-muted-foreground">
        {activity.map((line, index) => (
          // Lines are only ever added at the end.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={index} className="flex gap-3">
            <span className="flex h-5 items-center">
              <LineIcon line={line} />
            </span>
            <span className="min-w-0 wrap-anywhere">
              {describeActivity(line)}
              {" · "}
              <time dateTime={line.at} title={formatInstant(line.at)}>
                {formatAgo(line.at)}
              </time>
              {line.thread ? (
                <>
                  {" · "}
                  <ThreadLink thread={line.thread} />
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
