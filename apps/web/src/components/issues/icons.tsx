import type { IssuePriority, IssueStatus } from "@company/shared";
import { CircleCheck, CircleDashed, CircleEqual, CircleX, UserRound } from "lucide-react";
import { PersonAvatar } from "@/components/names";

/** A ring that fills up as the work goes on. `share` is a part of the way around. */
function Progress({ share, className }: { share: number; className: string }) {
  const around = 2 * Math.PI * 3;
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={`size-4 shrink-0 fill-none stroke-current ${className}`}
    >
      <circle cx="12" cy="12" r="10" strokeWidth="2.5" />
      {share > 0 ? (
        <circle
          cx="12"
          cy="12"
          r="3"
          strokeWidth="6"
          strokeDasharray={`${share * around} ${around}`}
          transform="rotate(-90 12 12)"
        />
      ) : null}
    </svg>
  );
}

export function StatusIcon({ status }: { status: IssueStatus }) {
  const quiet = "size-4 shrink-0 text-muted-foreground";
  switch (status) {
    case "backlog":
      return <CircleDashed aria-hidden className={quiet} />;
    case "todo":
      return <Progress share={0} className="text-muted-foreground" />;
    case "in_progress":
      return <Progress share={0.5} className="text-amber-600 dark:text-amber-500" />;
    case "in_review":
      return <Progress share={0.75} className="text-blue-600 dark:text-blue-400" />;
    case "done":
      return (
        <CircleCheck
          aria-hidden
          className="size-4 shrink-0 text-emerald-600 dark:text-emerald-500"
        />
      );
    case "canceled":
      return <CircleX aria-hidden className={quiet} />;
    case "duplicate":
      return <CircleEqual aria-hidden className={quiet} />;
  }
}

const bars = { low: 1, medium: 2, high: 3 };

export function PriorityIcon({ priority }: { priority: IssuePriority }) {
  if (priority === "urgent") {
    return (
      <svg viewBox="0 0 16 16" aria-hidden className="size-4 shrink-0">
        <rect
          x="1"
          y="1"
          width="14"
          height="14"
          rx="3"
          className="fill-orange-600 dark:fill-orange-500"
        />
        <path d="M8 4v5M8 11.5v.5" strokeWidth="2" strokeLinecap="round" className="stroke-white" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden
      className="size-4 shrink-0 fill-current text-muted-foreground"
    >
      {[0, 1, 2].map((index) =>
        priority === "none" ? (
          <rect key={index} x={1.5 + index * 5} y="7.25" width="3" height="1.5" rx="0.5" />
        ) : (
          <rect
            key={index}
            x={1.5 + index * 5}
            y={9 - index * 3}
            width="3"
            height={5 + index * 3}
            rx="1"
            opacity={index < bars[priority] ? 1 : 0.35}
          />
        ),
      )}
    </svg>
  );
}

export function AssigneeIcon({ name }: { name: string | undefined }) {
  return name ? (
    <PersonAvatar name={name} />
  ) : (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/60 text-muted-foreground"
    >
      <UserRound className="size-3" />
    </span>
  );
}
