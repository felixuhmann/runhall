import type { Thread } from "@company/shared";
import { cn } from "cn";
import { AlarmClock, AlarmClockOff, Check, MoreHorizontal, RotateCcw } from "lucide-react";
import { Hint } from "@/components/common/hint";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { nameOfThread } from "@/features/threads/model/threads";
import type { ThreadForm } from "@/features/threads/parts/thread-dialog";
import { SnoozeItems, ThreadMenuItems } from "@/features/threads/parts/thread-menu";

const actionClass =
  "inline-flex items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset aria-expanded:text-foreground pointer-coarse:w-9 pointer-coarse:justify-center [&_svg]:size-3.5";

/** Beside the link and not in it, because a link holds no buttons. */
export function ThreadActions({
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
