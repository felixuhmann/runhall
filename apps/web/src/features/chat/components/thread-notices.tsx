import type { Run } from "@company/shared";
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { pauseText } from "@/features/chat/model/pauses";
import { mayCostAgain } from "@/features/chat/model/thread-text";
import { useShell } from "@/hooks/use-shell";

const Warning = ({ children }: { children: ReactNode }) => (
  <Alert>
    <TriangleAlert />
    <AlertDescription>{children}</AlertDescription>
  </Alert>
);

/** Stands above the message box, because Try again is there and costs the person money. */
export const CostWarning = ({ run }: { run: Run }) =>
  run.reason && mayCostAgain(run) ? <Warning>{pauseText(run.reason)}</Warning> : null;

export function NoModel({ isCopy, isNoneLeft }: { isCopy: boolean; isNoneLeft: boolean }) {
  const { workspace } = useShell();
  return (
    <Warning>
      {isCopy
        ? "This thread has no model. "
        : "The model of this thread was removed, or its device was disconnected. "}
      {isNoneLeft
        ? `${workspace.owner.name} owns this workspace and can add one.`
        : "Pick one to go on."}
    </Warning>
  );
}
