import { issueKey } from "@company/shared";
import type { OrganizeInput, Thread } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { AlarmClockOff, CircleDot, Clock, RotateCcw, Users } from "lucide-react";
import { useRef, useState } from "react";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { RowMenu } from "@/components/common/row-menu";
import { customerPath } from "@/features/customers/model/address";
import { customerIcon } from "@/features/customers/parts/icons";
import { issuePath } from "@/features/issues/model/address";
import type { RunBegan } from "@/features/routines/model/routines";
import { ComesBack } from "@/features/routines/parts/comes-back";
import { useRoutineLink } from "@/features/routines/parts/use-routine-at";
import { threadQuery } from "@/features/threads/api/queries";
import { nameOfThread } from "@/features/threads/model/threads";
import { describeOwners, describePlace } from "@/features/threads/model/wording";
import { ThreadDialog } from "@/features/threads/parts/thread-dialog";
import type { ThreadForm } from "@/features/threads/parts/thread-dialog";
import { ThreadMenuItems } from "@/features/threads/parts/thread-menu";
import { useShell } from "@/hooks/use-shell";
import { formatDayAndTime } from "@/lib/format/time";
import { useOrganize } from "./use-organize.ts";

/**
 * The line above a thread: who owns it, whether someone put it aside, and what can be done about
 * that. Only its row in the sidebar settles it.
 */
export function ThreadBar({
  conversationId,
  began,
}: {
  conversationId: string;
  /** In a thread that a run of a routine opened. */
  began: RunBegan | undefined;
}) {
  const { me, workspace } = useShell();
  const { data: thread } = useQuery(threadQuery(workspace.id, conversationId));
  const organize = useOrganize(workspace.id);
  const [form, setForm] = useState<ThreadForm>();
  const bar = useRef<HTMLDivElement>(null);
  if (!thread) {
    // Keeps its height, so that the messages do not move.
    return <div className="h-10 shrink-0" />;
  }
  const change = (next: OrganizeInput) => {
    organize.mutate({ thread, change: next });
  };
  const state = describePlace(thread);
  const { place, revision: base, returns } = thread;
  return (
    <div ref={bar} className="shrink-0 px-4 md:px-8">
      <div className="mx-auto flex min-h-10 w-full max-w-3xl items-center gap-3 border-b py-1 text-sm">
        {began ? <Clock aria-hidden className="size-4 shrink-0" /> : null}
        <div className="flex min-w-0 flex-1 flex-col md:flex-row md:gap-3">
          <span
            className={cn("truncate font-medium", !began && "flex-1")}
            title={nameOfThread(thread)}
          >
            {nameOfThread(thread)}
          </span>
          {began ? (
            <time dateTime={began.at} className="flex-1 truncate text-muted-foreground">
              {formatDayAndTime(began.at)}
            </time>
          ) : null}
          {thread.shared ? (
            <span
              title={describeOwners(thread, me.user.id)}
              className="hidden max-w-1/3 items-center gap-1 text-muted-foreground md:flex"
            >
              <Users aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">{describeOwners(thread, me.user.id)}</span>
            </span>
          ) : null}
          {state ? (
            <span className="wrap-anywhere text-muted-foreground md:truncate" title={state}>
              {state}
            </span>
          ) : null}
        </div>
        <BarLinks thread={thread} />
        {state ? (
          <PendingButton
            icon={place.kind === "snoozed" ? AlarmClockOff : RotateCcw}
            variant="outline"
            size="sm"
            pending={organize.isPending}
            onClick={() => {
              change({ action: "wake", base });
            }}
          >
            {place.kind === "snoozed" ? "Wake" : "Reopen"}
          </PendingButton>
        ) : null}
        <RowMenu name="this thread">
          <ThreadMenuItems thread={thread} userId={me.user.id} change={change} open={setForm} />
        </RowMenu>
      </div>
      {returns.map((routine) => (
        <ComesBack key={routine.id} routine={routine} agent={thread.agent.name} />
      ))}
      {form ? (
        <ThreadDialog
          workspaceId={workspace.id}
          userId={me.user.id}
          form={form}
          thread={thread}
          onClose={() => {
            setForm(undefined);
          }}
          finalFocus={() => bar.current?.querySelector("button:last-of-type") ?? null}
        />
      ) : null}
    </div>
  );
}

/** What the thread belongs to. */
function BarLinks({ thread: { issueNumber, routine, sales } }: { thread: Thread }) {
  const { workspace } = useShell();
  const routineLink = useRoutineLink();
  return (
    <>
      {issueNumber === null ? null : (
        <LinkButton
          icon={CircleDot}
          variant="outline"
          size="sm"
          to={issuePath(workspace.id, issueNumber, { view: "all" })}
        >
          {issueKey(workspace.issuePrefix, issueNumber)}
        </LinkButton>
      )}
      {routine ? (
        <LinkButton
          icon={Clock}
          variant="outline"
          size="sm"
          to={routineLink(workspace.id, routine.id)}
        >
          Open routine
        </LinkButton>
      ) : null}
      {sales ? (
        <LinkButton
          icon={customerIcon[sales.kind]}
          variant="outline"
          size="sm"
          to={customerPath(workspace.id, sales)}
        >
          <span className="max-w-28 truncate sm:max-w-56">{sales.name}</span>
        </LinkButton>
      ) : null}
    </>
  );
}
