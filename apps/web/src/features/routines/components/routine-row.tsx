import { whensInWords } from "@company/shared";
import type { ListedRoutine } from "@company/shared";
import { Check, CircleAlert, Lock, Pencil, Play, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { RowMenu } from "@/components/common/row-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { AgentFace } from "@/features/people/parts/names";
import { useRead, useRetry, useStart } from "@/features/routines/api/mutations";
import { useEdit } from "@/features/routines/hooks/use-edit";
import {
  canRun,
  describeTrouble,
  nextText,
  routinePath,
  stateText,
} from "@/features/routines/model/routines";
import { showError } from "@/features/routines/parts/routine-notices";
import { RoutineSwitch } from "@/features/routines/parts/routine-switch";
import { RunOutcome } from "@/features/routines/parts/run-outcome";
import { TrashRoutine } from "@/features/routines/parts/trash-routine";
import { useWaiting } from "@/features/routines/parts/use-waiting";
import { useShell } from "@/hooks/use-shell";
import { formatDayWithin } from "@/lib/format/time";

const hasFailed = ({ trouble }: ListedRoutine) =>
  trouble.some(({ kind }) => kind === "failed" || kind === "paused");

/** One routine in the list. A click anywhere opens it, except on what can be done with it. */
export function RoutineRow({
  routine,
  isLast,
  onSwitch,
}: {
  routine: ListedRoutine;
  /** Whether someone switched this one last. */
  isLast: boolean;
  onSwitch: () => void;
}) {
  const { workspace } = useShell();
  const retry = useRetry(routine);
  const { id, name, agent, computer, when, isShared } = routine;
  const where = computer?.name ? `${agent.name} on ${computer.name}` : agent.name;
  return (
    <li className="@container relative flex items-center gap-3 px-4 py-3 text-sm hover:bg-muted/50">
      <AgentFace face={agent.face} />
      <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-1 @lg:flex-row @lg:items-center">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5">
            <Link
              to={routinePath(workspace.id, id)}
              className="truncate rounded-sm font-medium outline-none after:absolute after:inset-0 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {name}
            </Link>
            {isShared ? null : (
              <Lock role="img" aria-label="Only me" className="size-3.5 shrink-0" />
            )}
          </p>
          <p className="wrap-anywhere text-muted-foreground">
            {whensInWords(when)} · {where}
          </p>
        </div>
        <Standing routine={routine} />
      </div>
      <div className="relative flex shrink-0 items-center gap-2">
        {hasFailed(routine) ? (
          <span className="hidden @lg:block">
            <PendingButton
              icon={RotateCcw}
              variant="outline"
              size="sm"
              pending={retry.isPending}
              onClick={() => {
                retry.mutate(undefined, { onError: showError });
              }}
            >
              Try again
            </PendingButton>
          </span>
        ) : null}
        {canRun(routine) ? (
          <RoutineSwitch routine={routine} isLast={isLast} onSwitch={onSwitch} />
        ) : null}
        <Actions routine={routine} />
      </div>
    </li>
  );
}

/** The reason or the last run, and the next time. */
function Standing({ routine }: { routine: ListedRoutine }) {
  const { me } = useShell();
  const waiting = useWaiting(routine);
  const { state, trouble, last } = routine;
  const next = nextText(routine);
  // Its trouble says already how the last run went.
  const isSaid =
    (last?.state === "failed" || last?.state === "missed") &&
    trouble.some(({ kind }) => kind !== "unavailable" && kind !== "overdue");
  return (
    <div className="grid shrink-0 gap-y-1 text-muted-foreground @lg:justify-items-end">
      {trouble.map((item) => (
        <p key={item.kind} className="flex items-center gap-1.5 text-destructive">
          <CircleAlert aria-hidden className="size-4 shrink-0" />
          {describeTrouble(item).line}
        </p>
      ))}
      {next ? <p>Next {next}</p> : null}
      {state === "paused" && trouble.length === 0 ? <p>{stateText(routine, me.user.id)}</p> : null}
      {last && !isSaid ? (
        <p className="flex flex-wrap items-center gap-x-1.5">
          <RunOutcome
            run={last}
            isMine={waiting.some(({ routineRun }) => routineRun?.id === last.id)}
          />
          <time dateTime={last.dueAt}>{formatDayWithin(last.dueAt)}</time>
        </p>
      ) : null}
      {!last && state === "finished" ? <p>Never ran</p> : null}
    </div>
  );
}

function Actions({ routine }: { routine: ListedRoutine }) {
  const [isTrashing, setIsTrashing] = useState(false);
  const start = useStart(routine.id);
  const retry = useRetry(routine);
  const read = useRead(routine);
  const edit = useEdit(routine);
  const isRetry = hasFailed(routine);
  return (
    <>
      <RowMenu name={routine.name}>
        <DropdownMenuItem
          onClick={() => {
            (isRetry ? retry : start).mutate(undefined, { onError: showError });
          }}
        >
          {isRetry ? <RotateCcw aria-hidden /> : <Play aria-hidden />}
          {isRetry ? "Try again" : "Run now"}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={edit}>
          <Pencil aria-hidden />
          Edit
        </DropdownMenuItem>
        {routine.trouble.length > 0 ? (
          <DropdownMenuItem
            onClick={() => {
              read.mutate(undefined, { onError: showError });
            }}
          >
            <Check aria-hidden />
            Mark as read
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            setIsTrashing(true);
          }}
        >
          <Trash2 aria-hidden />
          Move to Trash
        </DropdownMenuItem>
      </RowMenu>
      <TrashRoutine
        routine={routine}
        isOpen={isTrashing}
        onOpenChange={setIsTrashing}
        onDone={() => undefined}
      />
    </>
  );
}
