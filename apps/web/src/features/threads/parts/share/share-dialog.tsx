import type { Thread } from "@company/shared";
import { Users } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { explainShare } from "@/features/threads/model/wording";
import { AgentChoice } from "@/features/threads/parts/share/agent-choice";
import { Facts } from "@/features/threads/parts/share/facts";
import { Messages } from "@/features/threads/parts/share/messages";
import { useSharing } from "@/features/threads/parts/share/use-sharing";
import type { Sharing } from "@/features/threads/parts/share/use-sharing";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** Copies an Only me thread into a new Shared one, once its person has looked at what goes along. */
export function ShareThreadDialog({
  workspaceId,
  thread,
  onClose,
  finalFocus,
}: {
  workspaceId: string;
  thread: Thread;
  onClose: () => void;
  finalFocus: false | (() => HTMLElement | null);
}) {
  const { workspace } = useShell();
  const sharing = useSharing(workspaceId, thread, onClose);
  const { agent, preview, chosen, share, submit } = sharing;
  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!share.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent
        finalFocus={finalFocus}
        className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>Share with workspace</DialogTitle>
          <DialogDescription>
            This copies messages into a new Shared thread in {workspace.name}. The original stays
            with you.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="-mx-4 grid min-h-0 content-start gap-4 overflow-y-auto overscroll-contain px-4 py-1">
            <AgentChoice sharing={sharing} />
            {agent ? <Preview sharing={sharing} /> : null}
          </div>
          {share.error ? <ErrorText>{explainShare(share.error)}</ErrorText> : null}
          <DialogFooter className="shrink-0">
            <DialogClose render={<Button variant="outline" />} disabled={share.isPending}>
              Cancel
            </DialogClose>
            <PendingButton
              icon={Users}
              type="submit"
              pending={share.isPending}
              disabled={!chosen || preview.isFetching || preview.error !== null}
            >
              Share with workspace
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** What the others would see, and what of it stays out. */
function Preview({
  sharing: { preview, chosen, decisions, files, isFixed, decide, setFiles },
}: {
  sharing: Sharing;
}) {
  if (preview.error) {
    return <ErrorText>{explain(preview.error)}</ErrorText>;
  }
  if (!preview.data) {
    return <Skeleton className="h-48" />;
  }
  return (
    <>
      <Facts preview={preview.data} name={chosen?.name} />
      <Messages
        preview={preview.data}
        decisions={decisions}
        files={files}
        isFixed={isFixed}
        onDecide={decide}
        onFiles={setFiles}
      />
    </>
  );
}
