import { endpoints } from "@company/shared";
import type { Thread } from "@company/shared";
import { Clock, X } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { useRoutineChange } from "@/features/routines/api/mutations";
import { isDue } from "@/features/routines/model/routines";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { formatDayWithin } from "@/lib/format/time";
import { useRoutineLink } from "./use-routine-at.ts";

/** Above a thread in which a routine answers: when its agent does so next, and how to end that. */
export function ComesBack({
  routine,
  agent,
}: {
  routine: Thread["returns"][number];
  agent: string;
}) {
  const { id, name, nextAt } = routine;
  const { workspace } = useShell();
  const routineLink = useRoutineLink();
  const cancel = useRoutineChange(workspace.id, () =>
    call(endpoints.changeRoutine, { workspaceId: workspace.id, routineId: id }, { change: "stop" }),
  );
  return (
    <div className="mx-auto flex min-h-10 w-full max-w-3xl items-center gap-3 border-b py-1 text-sm">
      <Clock aria-hidden className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 wrap-anywhere">
        {agent} comes back{" "}
        {nextAt === null ? (
          "when something happens"
        ) : isDue(routine) ? (
          "once nothing else goes on here"
        ) : (
          <time dateTime={nextAt}>{formatDayWithin(nextAt)}</time>
        )}
        {" · "}
        <Link to={routineLink(workspace.id, id)} className="underline underline-offset-4">
          {name}
        </Link>
      </p>
      <PendingButton
        icon={X}
        variant="outline"
        size="sm"
        pending={cancel.isPending}
        onClick={() => {
          cancel.mutate(undefined, {
            onError: (error) => {
              toast.error(explain(error));
            },
          });
        }}
      >
        Cancel
      </PendingButton>
    </div>
  );
}
