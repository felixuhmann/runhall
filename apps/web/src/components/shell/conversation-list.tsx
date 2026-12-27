import { isUnderWay } from "@company/shared";
import type { ConversationList as List, Thread, ThreadPlace } from "@company/shared";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import { cn } from "cn";
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CirclePause,
  Lock,
  MoreHorizontal,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useMatch } from "react-router";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { ThreadDialog } from "@/components/thread-forms";
import type { ThreadForm } from "@/components/thread-forms";
import { ThreadMenuItems, describeOwners, describePlace } from "@/components/thread-menu";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
} from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { conversationPath } from "@/lib/ask";
import { explain, formatAgo } from "@/lib/messages";
import { conversationsQuery } from "@/lib/queries";
import { formatLeft } from "@/lib/snooze";
import { nameOf, useOrganize } from "@/lib/threads";

const groups = [
  { place: "active", label: "Active" },
  { place: "snoozed", label: "Snoozed" },
  { place: "settled", label: "Settled" },
] as const;

interface Props {
  workspaceId: string;
  /** The person who looks at it. */
  userId: string;
  agentId: string | null;
  isPublic?: boolean;
}

/**
 * The threads this person sees with one agent, or with Ask when that is null, in the place where
 * everyone in them has them. A mark shows which are still working or paused. With a public agent,
 * most are shared, so a lock marks those that are only for this person, and a name those that
 * someone else owns.
 */
export function ConversationList({ workspaceId, userId, agentId, isPublic = false }: Props) {
  // The first group is always there, and each answer counts the threads in every place.
  const { data } = useInfiniteQuery(conversationsQuery(workspaceId, agentId, "active"));
  const counts = data?.pages.at(-1)?.counts;
  // Here instead of in the row, which moves to another group while the dialog is still open.
  const [dialog, setDialog] = useState<{ form: ThreadForm; thread: Thread }>();
  const list = useRef<HTMLElement>(null);
  // Only once the screen shows the change, which often moves the row to a group that is closed.
  useEffect(() => {
    const nav = list.current;
    if (dialog && nav) {
      return () => {
        const link = nav.querySelector<HTMLElement>(`[data-thread="${dialog.thread.id}"] a`);
        (link ?? nav.querySelector("button"))?.focus();
      };
    }
  }, [dialog]);
  return (
    <nav ref={list} aria-label={isPublic ? "Threads" : "Your conversations"}>
      {groups.map(({ place, label }) =>
        place === "active" || counts?.[place] ? (
          <Group
            key={place}
            workspaceId={workspaceId}
            userId={userId}
            agentId={agentId}
            isPublic={isPublic}
            place={place}
            label={place === "active" ? label : `${label} ${counts?.[place]}`}
            empty={
              counts && (counts.snoozed || counts.settled)
                ? "Nothing active"
                : agentId === null
                  ? "No questions yet"
                  : "No threads yet"
            }
            open={(form, thread) => {
              setDialog({ form, thread });
            }}
          />
        ) : null,
      )}
      {dialog ? (
        <ThreadDialog
          {...dialog}
          workspaceId={workspaceId}
          userId={userId}
          onClose={() => {
            setDialog(undefined);
          }}
          finalFocus={false}
        />
      ) : null}
    </nav>
  );
}

const threadsIn = (data: InfiniteData<List> | undefined) =>
  data?.pages.flatMap((page) => page.conversations) ?? [];

function Group({
  workspaceId,
  userId,
  agentId,
  isPublic = false,
  place,
  label,
  empty,
  open,
}: Props & {
  place: ThreadPlace;
  label: string;
  empty: string;
  open: (form: ThreadForm, thread: Thread) => void;
}) {
  const [isOpen, setIsOpen] = useState(place === "active");
  const { data, error, isPending, hasNextPage, isFetchingNextPage, fetchNextPage } =
    useInfiniteQuery({ ...conversationsQuery(workspaceId, agentId, place), enabled: isOpen });
  const threads = threadsIn(data);
  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} render={<SidebarGroup className="py-1" />}>
      <SidebarGroupLabel
        render={<CollapsibleTrigger />}
        className="group/label w-full cursor-pointer gap-1 hover:text-sidebar-foreground"
      >
        {label}
        <ChevronRight
          aria-hidden
          className="size-3.5! transition-transform group-data-panel-open/label:rotate-90"
        />
      </SidebarGroupLabel>
      <CollapsibleContent>
        <SidebarMenu aria-label={label}>
          {isPending ? <SidebarMenuSkeleton /> : null}
          {data && threads.length === 0 ? (
            <li className="px-2 py-1 text-sm text-sidebar-foreground/60">{empty}</li>
          ) : null}
          {threads.map((thread) => (
            <Row
              key={thread.id}
              to={conversationPath(workspaceId, agentId, thread.id)}
              workspaceId={workspaceId}
              userId={userId}
              thread={thread}
              isPublic={isPublic}
              open={open}
            />
          ))}
        </SidebarMenu>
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
      </CollapsibleContent>
    </Collapsible>
  );
}

function Row({
  to,
  workspaceId,
  userId,
  thread,
  isPublic,
  open,
}: {
  to: string;
  workspaceId: string;
  userId: string;
  thread: Thread;
  isPublic: boolean;
  open: (form: ThreadForm, thread: Thread) => void;
}) {
  const organize = useOrganize(workspaceId);
  const isActive = useMatch(to) !== null;
  const row = useRef<HTMLLIElement>(null);
  useHandOverFocus(row);
  const { id, shared, starter, owners, status, isWaiting, at, place, revision } = thread;
  const name = nameOf(thread);
  const change = (next: Parameters<typeof organize.mutate>[0]["change"]) => {
    // The buttons are not `disabled` meanwhile: one that is loses the focus, and the list with it.
    if (!organize.isPending) {
      organize.mutate({ thread, change: next });
    }
  };
  const [owner] = owners;
  const isMine = owners.some((one) => one.userId === userId);
  const audience = !isPublic
    ? null
    : shared
      ? `Shared, started by ${starter} · ${describeOwners(thread, userId)}`
      : "Only me";
  return (
    <SidebarMenuItem ref={row} data-thread={id}>
      <SidebarMenuButton
        isActive={isActive}
        className={cn(
          // The buttons need room only while they show.
          "pr-2! pointer-fine:group-focus-within/menu-item:pr-14! pointer-fine:group-hover/menu-item:pr-14! pointer-fine:group-has-aria-expanded/menu-item:pr-14! pointer-coarse:pr-18!",
          organize.isPending && "opacity-50",
        )}
        render={
          <Link
            to={to}
            title={[name, audience, describePlace(thread), formatAgo(at)]
              .filter(Boolean)
              .join(" · ")}
            aria-current={isActive ? "page" : undefined}
          />
        }
      >
        <span className="flex-1 truncate">{name}</span>
        {isPublic && !shared ? <Lock role="img" aria-label="Only me" /> : null}
        {isPublic && shared && !isMine && owner ? (
          <span className="max-w-16 shrink-0 truncate text-xs text-sidebar-foreground/60 pointer-coarse:hidden">
            {owner.name}
          </span>
        ) : null}
        {isWaiting ? <CircleHelp role="img" aria-label="Waiting for someone" /> : null}
        {isUnderWay(status) ? <Spinner role="img" aria-label="Working" /> : null}
        {status === "paused" && !isWaiting ? <CirclePause role="img" aria-label="Paused" /> : null}
        {place.kind === "snoozed" ? <TimeLeft until={place.until} /> : null}
      </SidebarMenuButton>
      {place.kind === "settled" ? null : (
        <SidebarMenuAction
          showOnHover
          title="Settle"
          aria-label={`Settle ${name}`}
          aria-disabled={organize.isPending}
          className="right-7 pointer-coarse:right-10 pointer-coarse:opacity-100"
          onClick={() => {
            change({ action: "settle", base: revision });
          }}
        >
          <Check aria-hidden />
        </SidebarMenuAction>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <SidebarMenuAction
              showOnHover
              title="Actions"
              aria-label={`Actions for ${name}`}
              aria-disabled={organize.isPending}
              className="pointer-coarse:opacity-100"
            />
          }
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-48">
          <ThreadMenuItems
            thread={thread}
            userId={userId}
            change={change}
            open={(form) => {
              open(form, thread);
            }}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

/** Goes on counting between two loads of the list. */
function TimeLeft({ until }: { until: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      clearInterval(tick);
    };
  }, []);
  return (
    <span className="shrink-0 text-xs text-sidebar-foreground/60 tabular-nums">
      {formatLeft(until, now)}
    </span>
  );
}

/**
 * When a row with the focus goes away, the one after it gets the focus, or else the one before, or
 * else the name of the first group.
 */
function useHandOverFocus(row: React.RefObject<HTMLLIElement | null>) {
  useLayoutEffect(() => {
    const item = row.current;
    return () => {
      if (item?.contains(document.activeElement)) {
        const next = item.nextElementSibling ?? item.previousElementSibling;
        const target = next?.querySelector("a") ?? item.closest("nav")?.querySelector("button");
        target?.focus();
      }
    };
  }, [row]);
}
