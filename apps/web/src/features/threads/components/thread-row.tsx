import { isUnderWay } from "@company/shared";
import type { Thread } from "@company/shared";
import { cn } from "cn";
import {
  AlarmClock,
  AlarmClockOff,
  Check,
  CircleHelp,
  CirclePause,
  Clock,
  Laptop,
  Lock,
  MoreHorizontal,
  RotateCcw,
  Users,
} from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import type { FocusEvent, ReactNode } from "react";
import { Link, useMatch } from "react-router";
import { Hint } from "@/components/common/hint";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { ModelIcon } from "@/features/models/parts/model-icon";
import { formatLeft } from "@/features/threads/model/snooze";
import { nameOfThread } from "@/features/threads/model/threads";
import type { ThreadForm } from "@/features/threads/parts/thread-forms";
import {
  SnoozeItems,
  ThreadMenuItems,
  describeOwners,
  describePlace,
} from "@/features/threads/parts/thread-menu";
import { useOrganize } from "@/features/threads/parts/use-organize";
import { formatAge, formatAgo } from "@/lib/format/time";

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
      <State thread={thread} now={now} />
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
      <Actions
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

/** What goes on in the thread, or how long ago something last did. */
function State({ thread, now }: { thread: Thread; now: number }) {
  const { place, isWaiting, waitsForDevice, device, status, at } = thread;
  if (place.kind === "snoozed") {
    return (
      <Marked className="text-under-way" icon={<AlarmClock aria-hidden />}>
        <span className="sr-only">Snoozed for </span>
        {formatLeft(place.until, now)}
      </Marked>
    );
  }
  if (isWaiting) {
    return (
      <Marked className="font-medium text-waiting" icon={<CircleHelp aria-hidden />}>
        Waiting
      </Marked>
    );
  }
  if (waitsForDevice) {
    return (
      <Marked className="font-medium" icon={<Laptop aria-hidden />}>
        Waiting<span className="sr-only"> for {device}</span>
      </Marked>
    );
  }
  if (isUnderWay(status)) {
    return (
      <Marked className="font-medium text-under-way" icon={<Spinner aria-hidden />}>
        Working
      </Marked>
    );
  }
  if (status === "paused" && place.kind === "active") {
    return (
      <Marked className="font-medium" icon={<CirclePause aria-hidden />}>
        Paused
      </Marked>
    );
  }
  const since = place.kind === "settled" ? place.at : at;
  return (
    <time dateTime={since}>
      <span aria-hidden>{formatAge(since, now)}</span>
      <span className="sr-only">{formatAgo(since, now)}</span>
    </time>
  );
}

function Marked({
  icon,
  className,
  children,
}: {
  icon: ReactNode;
  className: string;
  children: ReactNode;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1 [&>svg]:size-3.5", className)}>
      {icon}
      <span>{children}</span>
    </span>
  );
}

const actionClass =
  "inline-flex items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset aria-expanded:text-foreground pointer-coarse:w-9 pointer-coarse:justify-center [&_svg]:size-3.5";

/** Beside the link and not in it, because a link holds no buttons. */
function Actions({
  thread,
  userId,
  isPending,
  change,
  open,
}: {
  thread: Thread;
  userId: string;
  isPending: boolean;
  change: Parameters<typeof ThreadMenuItems>[0]["change"];
  open: (form: ThreadForm) => void;
}) {
  const { place, revision: base } = thread;
  const name = nameOfThread(thread);
  const settle = () => {
    change({ action: "settle", base });
  };
  return (
    <div
      className={cn(
        "pointer-events-none absolute right-1 flex items-stretch opacity-0 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 row-used:pointer-events-auto row-used:opacity-100",
        place.kind === "active" ? "top-2 h-5 pointer-coarse:top-0 pointer-coarse:h-9" : "inset-y-0",
      )}
    >
      {place.kind === "active" ? (
        <>
          <DropdownMenu>
            <Hint label="Snooze">
              <DropdownMenuTrigger
                aria-label={`Snooze ${name}`}
                aria-disabled={isPending}
                className={cn(actionClass, "pointer-coarse:hidden")}
              >
                <AlarmClock aria-hidden />
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="end" className="w-auto min-w-52">
              <SnoozeItems
                onChoose={(until) => {
                  change({ action: "snooze", until: until.toISOString(), base });
                }}
                onOther={() => {
                  open("snooze");
                }}
              />
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            aria-label={`Settle ${name}`}
            aria-disabled={isPending}
            className={actionClass}
            onClick={settle}
          >
            <Check aria-hidden />
            <span className="pointer-coarse:hidden">Settle</span>
          </button>
        </>
      ) : (
        <Hint label={place.kind === "snoozed" ? "Wake" : "Reopen"}>
          <button
            type="button"
            aria-label={`${place.kind === "snoozed" ? "Wake" : "Reopen"} ${name}`}
            aria-disabled={isPending}
            className={actionClass}
            onClick={() => {
              change({ action: "wake", base });
            }}
          >
            {place.kind === "snoozed" ? <AlarmClockOff aria-hidden /> : <RotateCcw aria-hidden />}
          </button>
        </Hint>
      )}
      <DropdownMenu>
        <Hint label="Actions">
          <DropdownMenuTrigger
            aria-label={`Actions for ${name}`}
            aria-disabled={isPending}
            className={actionClass}
          >
            <MoreHorizontal aria-hidden />
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent align="end" className="w-auto min-w-48">
          {place.kind === "settled" ? null : (
            <DropdownMenuItem onClick={settle}>
              <Check />
              Settle
            </DropdownMenuItem>
          )}
          <ThreadMenuItems thread={thread} userId={userId} change={change} open={open} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/**
 * When a row with the focus goes away, the one after it gets the focus, or else the one before, or
 * else the whole list. A menu of the row keeps the focus until it has faded out, which can take
 * longer than the change that was chosen in it.
 */
function useHandOverFocus() {
  const row = useRef<HTMLLIElement>(null);
  const focused = useRef<Element>(null);
  useLayoutEffect(() => {
    const item = row.current;
    return () => {
      const { activeElement } = document;
      if (item && (item.contains(activeElement) || activeElement === focused.current)) {
        const links = [...(item.parentElement?.querySelectorAll("a") ?? [])];
        const at = links.findIndex((link) => item.contains(link));
        (links[at + 1] ?? links[at - 1] ?? item.closest("nav"))?.focus();
      }
    };
  }, []);
  return {
    ref: row,
    /** Also from its menus, which stand elsewhere on the page. */
    onFocus: ({ target }: FocusEvent) => {
      focused.current = target;
    },
  };
}
