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
import { describeOwners } from "@/features/threads/model/wording";
import type { ThreadForm } from "@/features/threads/parts/thread-dialog";
import { useShell } from "@/hooks/use-shell";

interface ItemsProps {
  thread: Thread;
  userId: string;
  change: (change: OrganizeInput) => void;
  open: (form: ThreadForm) => void;
}

/**
 * What anyone in a thread can do with it, apart from Settle, which only its row in the sidebar has.
 * Belongs into the content of a menu.
 */
export function ThreadMenuItems(props: ItemsProps) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const { thread, open } = props;
  const { shared, status, isWaiting } = thread;
  const isFinished = (status === "complete" || status === "stopped") && !isWaiting;
  return (
    <>
      <PlaceItems {...props} />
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
      {shared ? <OwnerItems {...props} /> : null}
      {!shared && isFinished ? (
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

/** Puts it aside or takes it back. */
function PlaceItems({ thread: { place, revision: base }, change, open }: ItemsProps) {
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
    </>
  );
}

function OwnerItems({ thread, userId, change, open }: ItemsProps) {
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel className="max-w-56 wrap-anywhere">
          {describeOwners(thread, userId)}
        </DropdownMenuLabel>
        {thread.owners.some((owner) => owner.userId === userId) ? null : (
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
