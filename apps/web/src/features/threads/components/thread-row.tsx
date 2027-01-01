import type { Thread } from "@company/shared";
import { cn } from "cn";
import { useId } from "react";
import { Link, useMatch } from "react-router";
import { ThreadActions } from "@/features/threads/components/thread-actions";
import { ActiveLines, AsideLine } from "@/features/threads/components/thread-lines";
import { useHandOverFocus } from "@/features/threads/hooks/use-hand-over-focus";
import { nameOfThread } from "@/features/threads/model/threads";
import { describeAudience, describePlace } from "@/features/threads/model/wording";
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
  const isActive = thread.place.kind === "active";
  const audience = describeAudience(thread, userId);
  return (
    <li
      {...handingOver}
      data-thread={thread.id}
      className={cn("group/thread relative", organize.isPending && "opacity-50")}
    >
      <Link
        to={to}
        title={[
          nameOfThread(thread),
          thread.agent.name,
          audience,
          describePlace(thread),
          formatAgo(thread.at, now),
        ]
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
          <ActiveLines id={id} thread={thread} now={now} />
        ) : (
          <AsideLine id={id} thread={thread} audience={audience} isOpen={isOpen} now={now} />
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
