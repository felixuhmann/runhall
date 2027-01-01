import type { OrganizeInput, Thread } from "@company/shared";
import {
  AlarmClock,
  AlarmClockOff,
  CalendarClock,
  Clock,
  Pencil,
  RotateCcw,
  UserPlus,
  Users,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import { conversationPath } from "@/features/chat/model/address";
import { writing } from "@/features/routines/model/routines";
import { formatUntil, snoozeChoices } from "@/features/threads/model/snooze";
import type { ThreadForm } from "@/features/threads/parts/thread-forms";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

/**
 * What anyone in a thread can do with it, apart from Settle, which only its row in the sidebar has.
 * Belongs into the content of a menu.
 */
export function ThreadMenuItems({
  thread,
  userId,
  change,
  open,
}: {
  thread: Thread;
  userId: string;
  change: (change: OrganizeInput) => void;
  open: (form: ThreadForm) => void;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { place, shared, owners, status, isWaiting, revision: base } = thread;
  const isFinished = (status === "complete" || status === "stopped") && !isWaiting;
  const isOwner = owners.some((owner) => owner.userId === userId);
  return (
    <>
      {place.kind === "active" ? null : (
        <DropdownMenuItem
          onClick={() => {
            change({ action: "wake", base });
          }}
        >
          {place.kind === "snoozed" ? <AlarmClockOff /> : <RotateCcw />}
          {place.kind === "snoozed" ? "Wake" : "Reopen"}
        </DropdownMenuItem>
      )}
      {place.kind === "settled" ? null : (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <AlarmClock />
            {place.kind === "snoozed" ? "Snooze again" : "Snooze"}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-52">
            <SnoozeItems
              onChoose={(until) => {
                change({ action: "snooze", until: until.toISOString(), base });
              }}
              onOther={() => {
                open("snooze");
              }}
            />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      <DropdownMenuItem
        onClick={() => {
          open("rename");
        }}
      >
        <Pencil />
        Rename
      </DropdownMenuItem>
      {/* The thread of a run belongs to one already. */}
      {thread.routine ? null : (
        <DropdownMenuItem
          onClick={() =>
            void navigate(conversationPath(workspace.id, thread.agent.id, thread.id), {
              state: writing("Make a routine of what you did in this thread. "),
            })
          }
        >
          <Clock />
          Make this a routine
        </DropdownMenuItem>
      )}
      {shared ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel className="max-w-56 wrap-anywhere">
              {describeOwners(thread, userId)}
            </DropdownMenuLabel>
            {isOwner ? null : (
              <DropdownMenuItem
                onClick={() => {
                  change({ action: "assign", userId });
                }}
              >
                <UserPlus />
                Assign to me
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={() => {
                open("assign");
              }}
            >
              <Users />
              Assign to…
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </>
      ) : isFinished ? (
        <DropdownMenuItem
          onClick={() => {
            open("share");
          }}
        >
          <Users />
          Share with workspace…
        </DropdownMenuItem>
      ) : null}
    </>
  );
}

/** The times are those of the moment the menu opens. */
export function SnoozeItems({
  onChoose,
  onOther,
}: {
  onChoose: (until: Date) => void;
  onOther: () => void;
}) {
  const [now] = useState(() => new Date());
  return (
    <>
      {snoozeChoices(now).map(({ label, until }) => (
        <DropdownMenuItem
          key={label}
          onClick={() => {
            onChoose(until);
          }}
        >
          {label}
          <span className="ml-auto pl-4 text-xs text-muted-foreground">
            {formatUntil(until.toISOString(), now)}
          </span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={onOther}>
        <CalendarClock />
        Pick a time…
      </DropdownMenuItem>
    </>
  );
}

/** Such as `Owned by you and Jay`. */
export function describeOwners({ owners }: Thread, userId: string): string {
  const others = owners.filter((owner) => owner.userId !== userId).map(({ name }) => name);
  return `Owned by ${formatNames(others.length < owners.length ? ["you", ...others] : others)}`;
}

/** Who put a thread aside, and until when. Null while it is active. */
export function describePlace({ place }: Thread): string | null {
  switch (place.kind) {
    case "active":
      return null;
    case "snoozed":
      return `Snoozed by ${place.by} until ${formatUntil(place.until)}`;
    case "settled":
      return place.by === null ? "Settled after 7 quiet days" : `Settled by ${place.by}`;
  }
}
