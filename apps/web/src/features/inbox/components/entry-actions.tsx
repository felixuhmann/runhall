import type { OrganizeInput } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { AlarmClock, ArrowRight } from "lucide-react";
import { useState } from "react";
import { LinkButton } from "@/components/common/buttons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { useNext } from "@/features/inbox/hooks/use-next-entry";
import { inboxPath } from "@/features/inbox/model/inbox";
import { threadQuery } from "@/features/threads/api/queries";
import { ThreadDialog } from "@/features/threads/parts/thread-forms";
import { SnoozeItems } from "@/features/threads/parts/thread-menu";
import { useOrganize } from "@/features/threads/parts/use-organize";
import { useShell } from "@/hooks/use-shell";

/** Later snoozes the thread for everyone in it, and all its entries go with it. */
export function EntryActions({
  next,
  goOn,
  threadId,
  canWait,
}: ReturnType<typeof useNext> & { threadId: string; canWait: boolean }) {
  const { me, workspace } = useShell();
  const { data: thread } = useQuery(threadQuery(workspace.id, threadId));
  const organize = useOrganize(workspace.id);
  const [isPicking, setIsPicking] = useState(false);
  const snooze = (until: Date) => {
    if (thread) {
      const change: OrganizeInput = {
        action: "snooze",
        until: until.toISOString(),
        base: thread.revision,
      };
      organize.mutate({ thread, change }, { onSuccess: goOn });
    }
  };
  return (
    <>
      {canWait ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                disabled={!thread || organize.isPending}
                focusableWhenDisabled
              />
            }
          >
            <AlarmClock aria-hidden data-icon="inline-start" />
            Later
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <SnoozeItems
              onChoose={snooze}
              onOther={() => {
                setIsPicking(true);
              }}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <NextEntry next={next} />
      {isPicking && thread ? (
        <ThreadDialog
          workspaceId={workspace.id}
          userId={me.user.id}
          form="snooze"
          thread={thread}
          onClose={() => {
            setIsPicking(false);
          }}
          onSaved={goOn}
          finalFocus={() => null}
        />
      ) : null}
    </>
  );
}

export function NextEntry({ next }: Pick<ReturnType<typeof useNext>, "next">) {
  const { workspace } = useShell();
  return next === inboxPath(workspace.id) ? null : (
    <LinkButton icon={ArrowRight} variant="outline" size="sm" to={next}>
      Next
    </LinkButton>
  );
}
