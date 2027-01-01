import type { Recording } from "@company/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import { Button } from "@/components/ui/button";
import { useDiscardRecording } from "@/features/skills/api/drafts";
import { useShell } from "@/hooks/use-shell";

export const DraftButtons = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3">{children}</div>
);

export function DiscardDraft({
  recording: { id: recordingId },
  thread,
  onDone,
}: {
  recording: Recording;
  thread: string;
  /** Before it leaves for the thread. */
  onDone?: () => void;
}) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const navigate = useNavigate();
  const [isAsked, setIsAsked] = useState(false);
  const discard = useDiscardRecording(workspaceId, recordingId, async () => {
    onDone?.();
    await navigate(thread);
  });
  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          discard.reset();
          setIsAsked(true);
        }}
      >
        <Trash2 aria-hidden data-icon="inline-start" />
        Discard
      </Button>
      <Confirm
        isOpen={isAsked}
        onOpenChange={setIsAsked}
        icon={Trash2}
        title="Discard this draft?"
        body="Runhall deletes the draft and what you recorded. Nobody can undo this."
        action="Discard"
        mutation={discard}
        onDone={() => {
          toast.success("Draft discarded.");
        }}
      />
    </>
  );
}
