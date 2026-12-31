import type { ConversationList, Thread, ThreadPlace } from "@company/shared";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FocusEvent, SyntheticEvent } from "react";
import { useParams } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { conversationQuery } from "@/features/chat/api/queries";
import { conversationPath, threadAmongAllPath } from "@/features/chat/model/conversations";
import { conversationsQuery, threadQuery } from "@/features/threads/api/queries";
import { ThreadRow } from "@/features/threads/components/thread-row";
import { ThreadDialog } from "@/features/threads/parts/thread-forms";
import type { ThreadForm } from "@/features/threads/parts/thread-forms";
import { inOrder } from "@/features/threads/parts/use-organize";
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
  const now = useNow();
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

const threadsIn = (data: InfiniteData<ConversationList> | undefined) =>
  data?.pages.flatMap((page) => page.conversations) ?? [];

function useThreads(agentId: string | null, place: ThreadPlace) {
  const { workspace } = useShell();
  const query = useInfiniteQuery(conversationsQuery(workspace.id, agentId, place));
  const threads = threadsIn(query.data);
  const open = useOpenThread();
  const last = threads.at(-1);
  // An open thread that is older than what is loaded stands at the end until its own page is there.
  if (query.hasNextPage && open?.place.kind === place && last && open.at < last.at) {
    threads.push(open);
  }
  // Each answer counts the threads in every place.
  return { query, threads, counts: query.data?.pages.at(-1)?.counts };
}

/** Undefined for a task, which stands in no list. The screen of the thread loads the messages. */
function useOpenThread() {
  const { workspace } = useShell();
  const { conversationId = "" } = useParams();
  const { data: isListed = false } = useQuery({
    ...conversationQuery(workspace.id, conversationId),
    enabled: false,
    select: ({ events }) => events[0]?.kind !== "task",
  });
  const { data } = useQuery({ ...threadQuery(workspace.id, conversationId), enabled: isListed });
  return isListed ? data : undefined;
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

/**
 * Every row stays where it is while someone uses the list. Otherwise something elsewhere would move
 * another thread under the pointer, and a row that moves loses the focus.
 */
function useHeldOrder(threads: Array<Thread>, isInUse: boolean, isFixed: boolean) {
  const [held, setHeld] = useState<Array<string> | null>(null);
  const shown = inOrder(threads, held, isFixed);
  if (isInUse && held?.length !== shown.length) {
    setHeld(shown.map(({ id }) => id));
  } else if (!isInUse && held) {
    setHeld(null);
  }
  return shown;
}

/** Whether someone points at the list, moves through it by keyboard or has a menu of it open. */
function useInUse() {
  const [isInUse, setIsInUse] = useState(false);
  const look = ({ currentTarget }: SyntheticEvent, isPointedAt: boolean) => {
    setIsInUse(
      isPointedAt ||
        currentTarget.querySelector(":focus-visible, [aria-haspopup][aria-expanded=true]") !== null,
    );
  };
  return {
    isInUse,
    onPointerEnter: (event: SyntheticEvent) => {
      look(event, true);
    },
    onPointerLeave: (event: SyntheticEvent) => {
      look(event, false);
    },
    onFocus: (event: FocusEvent) => {
      look(event, event.currentTarget.matches(":hover"));
    },
    onBlur: (event: FocusEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        look(event, event.currentTarget.matches(":hover"));
      }
    },
  };
}

const TICK_MS = 30_000;

/** Goes on between two loads of the list, which change nothing while nothing happens. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(tick);
    };
  }, []);
  return now;
}
