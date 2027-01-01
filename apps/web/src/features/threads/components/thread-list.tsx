import type { Thread, ThreadPlace } from "@company/shared";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { conversationPath, threadAmongAllPath } from "@/features/chat/model/address";
import { ThreadRow } from "@/features/threads/components/thread-row";
import { useHeldOrder, useInUse } from "@/features/threads/hooks/use-held-order";
import { useThreads } from "@/features/threads/hooks/use-threads";
import { ThreadDialog } from "@/features/threads/parts/thread-dialog";
import type { ThreadForm } from "@/features/threads/parts/thread-dialog";
import { useNow } from "@/hooks/use-now";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

const aside = [
  { place: "snoozed", label: "Snoozed" },
  { place: "settled", label: "Settled" },
] as const;

/**
 * The threads this person sees with one agent, or with all of them, in the place where everyone in
 * them has them. Those that were put aside stay closed below the active ones.
 */
export function ThreadList({ agentId }: { agentId: string | null }) {
  const { me, workspace } = useShell();
  const active = useThreads(agentId, "active");
  // Goes on between two loads of the list, which change nothing while nothing happens.
  const now = useNow(30_000);
  // Here instead of in the row, which moves to another group while the dialog is still open.
  const [dialog, setDialog] = useState<{ form: ThreadForm; thread: Thread }>();
  const list = useRef<HTMLElement>(null);
  const { isInUse, ...using } = useInUse();
  const { isInUse: isAsideInUse, ...usingAside } = useInUse();
  // Only once the screen shows the change, which often moves the row to a group that is closed.
  useEffect(() => {
    const nav = list.current;
    if (dialog && nav) {
      return () => {
        const link = nav.querySelector<HTMLElement>(`[data-thread="${dialog.thread.id}"] a`);
        (link ?? nav).focus();
      };
    }
  }, [dialog]);
  const rows = {
    agentId,
    now,
    isInUse,
    isAsideInUse,
    open: (form: ThreadForm, thread: Thread) => {
      setDialog({ form, thread });
    },
  };
  return (
    <>
      <nav
        ref={list}
        tabIndex={-1}
        aria-label="Threads"
        className="grid gap-2 p-2 outline-none"
        {...using}
      >
        <Rows {...rows} place="active" label="Active" found={active} />
        <div className="grid gap-2" {...usingAside}>
          {aside.map(({ place, label }) =>
            active.counts?.[place] ? (
              <Aside
                key={place}
                {...rows}
                place={place}
                label={`${label} ${active.counts[place]}`}
              />
            ) : null,
          )}
        </div>
      </nav>
      {/* Outside, so that pointing at it is not pointing at the list. */}
      {dialog ? (
        <ThreadDialog
          {...dialog}
          workspaceId={workspace.id}
          userId={me.user.id}
          onClose={() => {
            setDialog(undefined);
          }}
          finalFocus={false}
        />
      ) : null}
    </>
  );
}

interface RowsProps {
  agentId: string | null;
  now: number;
  isInUse: boolean;
  /** Then no thread is added above, because it would push the groups below away. */
  isAsideInUse: boolean;
  open: (form: ThreadForm, thread: Thread) => void;
}

function Aside({
  place,
  label,
  ...rows
}: RowsProps & { place: (typeof aside)[number]["place"]; label: string }) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group/label flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring">
        <ChevronRight
          aria-hidden
          className="size-3.5 transition-transform group-data-panel-open/label:rotate-90"
        />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <AsideRows {...rows} place={place} label={label} />
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Mounted only while the group is open, so that a closed one asks for nothing. */
function AsideRows({
  place,
  ...rows
}: RowsProps & { place: (typeof aside)[number]["place"]; label: string }) {
  return <Rows {...rows} place={place} found={useThreads(rows.agentId, place)} />;
}

function Rows({
  place,
  label,
  found: {
    query: { data, error, isPending, hasNextPage, isFetchingNextPage, fetchNextPage },
    threads,
    counts,
  },
  agentId,
  now,
  isInUse,
  isAsideInUse,
  open,
}: RowsProps & { place: ThreadPlace; label: string; found: ReturnType<typeof useThreads> }) {
  const { me, workspace } = useShell();
  const shown = useHeldOrder(threads, isInUse && data !== undefined, isAsideInUse);
  const height = place === "active" ? "h-19.5" : "h-9";
  return (
    <>
      <ul aria-label={label} className="grid grid-cols-1 gap-1">
        {isPending ? <Skeleton className={height} /> : null}
        {data && shown.length === 0 ? (
          <li className="px-2.5 py-1 text-sm text-muted-foreground">
            {counts?.snoozed || counts?.settled ? "Nothing active" : "No threads yet"}
          </li>
        ) : null}
        {shown.map(({ id, thread }) =>
          thread ? (
            <ThreadRow
              key={id}
              to={
                agentId
                  ? conversationPath(workspace.id, agentId, id)
                  : threadAmongAllPath(workspace.id, id)
              }
              workspaceId={workspace.id}
              userId={me.user.id}
              thread={thread}
              now={now}
              open={open}
            />
          ) : (
            <li key={id} aria-hidden className={height} />
          ),
        )}
      </ul>
      {hasNextPage ? (
        <PendingButton
          icon={ChevronDown}
          variant="ghost"
          size="sm"
          pending={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          Show more
        </PendingButton>
      ) : null}
      {error ? <ErrorText>{explain(error)}</ErrorText> : null}
    </>
  );
}
