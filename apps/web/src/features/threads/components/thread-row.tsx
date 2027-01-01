import type { Thread } from "@company/shared";
import { cn } from "cn";
import { Clock, Laptop, Lock, Users } from "lucide-react";
import { useId } from "react";
import { Link, useMatch } from "react-router";
import { ModelIcon } from "@/features/models/parts/model-icon";
import { ThreadActions } from "@/features/threads/components/thread-actions";
import { ThreadState } from "@/features/threads/components/thread-state";
import { useHandOverFocus } from "@/features/threads/hooks/use-hand-over-focus";
import { nameOfThread } from "@/features/threads/model/threads";
import { describeOwners, describePlace } from "@/features/threads/model/wording";
import type { ThreadForm } from "@/features/threads/parts/thread-dialog";
import { useOrganize } from "@/features/threads/parts/use-organize";
import { formatAgo } from "@/lib/format/time";

/**
 * One thread in a list. An active one has three lines: its agent and its state, its name, and who
 * sees it and its model. One that was put aside has a single line. The proportions are those of T3
 * Code. What can be done with it takes the place of the state while someone points at the row or
 * moves through it by keyboard, and is always there on a touch screen.
 */
export function ThreadRow({
  thread,
  to,
  workspaceId,
  userId,
  now,
  open,
}: {
  thread: Thread;
  to: string;
  workspaceId: string;
  /** The person who looks at it. */
  userId: string;
  now: number;
  open: (form: ThreadForm, thread: Thread) => void;
}) {
  const organize = useOrganize(workspaceId);
  const isOpen = useMatch(to) !== null;
  const handingOver = useHandOverFocus();
  const id = useId();
  const { agent, shared, starter, at, place, model, device } = thread;
  const name = nameOfThread(thread);
  const runsOn = model && device ? `${model} on ${device}` : model;
  const isActive = place.kind === "active";
  const audience = shared
    ? `Shared, started by ${starter} · ${describeOwners(thread, userId)}`
    : "Only me";
  const face = (
    <span aria-hidden className="shrink-0 text-sm leading-none">
      {agent.face}
    </span>
  );
  const ofRoutine = thread.routine ? (
    <Clock role="img" aria-label="Run of" className="mr-1.5 mb-0.5 inline size-3.5" />
  ) : null;
  const state = (
    <span className="flex shrink-0 tabular-nums row-used:pointer-events-none row-used:absolute row-used:opacity-0">
      <ThreadState thread={thread} now={now} />
    </span>
  );
  return (
    <li
      {...handingOver}
      data-thread={thread.id}
      className={cn("group/thread relative", organize.isPending && "opacity-50")}
    >
      <Link
        to={to}
        title={[name, agent.name, audience, describePlace(thread), formatAgo(at, now)]
          .filter(Boolean)
          .join(" · ")}
        aria-current={isOpen ? "page" : undefined}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-top ${id}-bottom`}
        className={cn(
          "block rounded-md px-2.5 text-muted-foreground outline-none select-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset",
          isActive ? "py-2" : "flex h-9 items-center gap-2",
          isOpen
            ? "bg-background shadow-[inset_0_0_0_1px_var(--sidebar-border)] dark:bg-sidebar-accent dark:shadow-none forced-colors:outline-2 forced-colors:-outline-offset-2 forced-colors:outline-solid"
            : "group-hover/thread:bg-background/60 dark:group-hover/thread:bg-sidebar-accent/60",
        )}
      >
        {isActive ? (
          <>
            <span
              id={`${id}-top`}
              className="flex h-5 items-center gap-1.5 text-xs pointer-coarse:pr-16 row-used:pr-28"
            >
              {face}
              <span className="min-w-0 flex-1 truncate">{agent.name}</span>
              {state}
            </span>
            <span
              id={`${id}-name`}
              className="mt-1 block truncate text-sm leading-5 font-medium text-sidebar-foreground"
            >
              {ofRoutine}
              {name}
            </span>
            <span id={`${id}-bottom`} className="mt-0.5 flex min-h-4 items-center gap-1.5 text-xs">
              <Audience thread={thread} />
              {model && runsOn ? (
                <span
                  role="img"
                  aria-label={runsOn}
                  title={runsOn}
                  className="ml-auto flex gap-1 *:size-3.5"
                >
                  {device ? <Laptop aria-hidden /> : null}
                  <ModelIcon name={model} />
                </span>
              ) : null}
            </span>
          </>
        ) : (
          <>
            {face}
            <span
              id={`${id}-name`}
              className={cn(
                "min-w-0 flex-1 truncate text-sm group-hover/thread:text-sidebar-foreground",
                isOpen && "text-sidebar-foreground",
              )}
            >
              {ofRoutine}
              {name}
            </span>
            <span
              id={`${id}-top`}
              className="flex h-6 items-center text-xs pointer-coarse:pr-16 row-used:w-12"
            >
              <span className="sr-only">{agent.name}</span>
              {state}
            </span>
            <span id={`${id}-bottom`} className="sr-only">
              {audience}
            </span>
          </>
        )}
      </Link>
      <ThreadActions
        thread={thread}
        userId={userId}
        isPending={organize.isPending}
        change={(change) => {
          // The buttons are not `disabled` meanwhile: one that is loses the focus, and the list with it.
          if (!organize.isPending) {
            organize.mutate({ thread, change });
          }
        }}
        open={(form) => {
          open(form, thread);
        }}
      />
    </li>
  );
}

function Audience({ thread: { shared, owners } }: { thread: Thread }) {
  return shared ? (
    <>
      <Users role="img" aria-label="Shared, owned by" className="size-3.5 shrink-0" />
      <span className="truncate">{owners.map(({ name }) => name).join(", ")}</span>
    </>
  ) : (
    <>
      <Lock aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">Only me</span>
    </>
  );
}
