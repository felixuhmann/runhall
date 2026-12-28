import type { Objective, Project, ProjectActivity as Line } from "@company/shared";
import {
  Calendar,
  Flag,
  History,
  Pencil,
  Plus,
  Trash2,
  Undo2,
  UserMinus,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { ThreadLink } from "@/components/author";
import { ProjectStatusIcon } from "@/components/projects/project-status";
import { Button } from "@/components/ui/button";
import { formatAgo, formatInstant } from "@/lib/messages";
import { describeProjectActivity } from "@/lib/projects";

const icons: Record<Exclude<Line["kind"], "status">, LucideIcon> = {
  created: Plus,
  name: Pencil,
  summary: Pencil,
  lead: UserRound,
  lead_left: UserMinus,
  start: Calendar,
  target: Flag,
  trashed: Trash2,
  restored: Undo2,
};

function LineIcon({ line }: { line: Line }) {
  if (line.kind === "status") {
    return <ProjectStatusIcon status={line.to} />;
  }
  const Icon = icons[line.kind];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

const FEW = 5;

/** What happened to the project or the objective itself. It starts with the last lines only. */
export function ProjectActivity({ project: { kind, activity } }: { project: Project | Objective }) {
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? activity : activity.slice(-FEW);
  return (
    <section aria-label="Activity" className="grid content-start gap-4 border-t pt-6">
      <h2 className="font-semibold">Activity</h2>
      {shown.length < activity.length ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIsWhole(true);
            }}
          >
            <History aria-hidden data-icon="inline-start" />
            Show all {activity.length}
          </Button>
        </div>
      ) : null}
      <ol className="grid gap-4 text-sm text-muted-foreground">
        {shown.map((line, index) => (
          // oxlint-disable-next-line react/no-array-index-key
          <li key={activity.length - shown.length + index} className="flex gap-3">
            <span className="flex h-5 w-6 shrink-0 items-center justify-center">
              <LineIcon line={line} />
            </span>
            <span className="min-w-0 wrap-anywhere">
              {describeProjectActivity(line, kind)}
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
