import type { RoutineRun, RoutineRunState } from "@company/shared";
import {
  CircleAlert,
  CircleCheck,
  CircleStop,
  Hand,
  Hourglass,
  LoaderCircle,
  SkipForward,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { outcomeText } from "@/features/routines/model/routines";

const icons: Record<RoutineRunState, LucideIcon> = {
  working: LoaderCircle,
  waits: Hand,
  done: CircleCheck,
  stopped: CircleStop,
  missed: CircleAlert,
  skipped: SkipForward,
  expired: Hourglass,
  failed: CircleAlert,
};
const tones: Partial<Record<RoutineRunState, string>> = {
  waits: "text-amber-600 dark:text-amber-500",
  missed: "text-destructive",
  failed: "text-destructive",
};

/** How a run stands. It is green only for one that had something to say. */
export function RunOutcome({
  run,
  isMine = false,
  hasLine = false,
}: {
  run: Pick<RoutineRun, "state" | "computer">;
  /** Whether it waits for whoever looks. */
  isMine?: boolean;
  hasLine?: boolean;
}) {
  const Icon = icons[run.state];
  const tone =
    run.state === "done" && hasLine
      ? "text-emerald-600 dark:text-emerald-500"
      : (tones[run.state] ?? "text-muted-foreground");
  return (
    <span className={`flex items-center gap-1.5 whitespace-nowrap ${tone}`}>
      <Icon aria-hidden className="size-4 shrink-0" />
      {outcomeText(run, isMine)}
    </span>
  );
}
