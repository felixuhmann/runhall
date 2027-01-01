import type { Agent, Run } from "@company/shared";
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { pauseText } from "@/features/chat/model/pauses";
import { mayCostAgain } from "@/features/chat/model/thread-text";
import { NoModels } from "@/features/models/parts/no-models";
import { useShell } from "@/hooks/use-shell";

const Warning = ({ children }: { children: ReactNode }) => (
  <Alert>
    <TriangleAlert />
    <AlertDescription className="wrap-anywhere">{children}</AlertDescription>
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

/** Before the first message to an agent. */
export function NoModelYet({
  agent: { name, yours, canEdit },
  isPickGone,
  isAnyOffered,
}: {
  agent: Agent;
  /** Whether the one that someone picked is not offered any more. */
  isPickGone: boolean;
  isAnyOffered: boolean;
}) {
  if (isPickGone && yours?.model) {
    return (
      <Warning>The model that you picked is not offered now. Pick one for this thread.</Warning>
    );
  }
  const where = canEdit ? " Its settings hold the one for every new thread." : "";
  return (
    <Warning>
      {isAnyOffered ? (
        `${name} has no model of its own. Pick one for this thread.${where}`
      ) : (
        <NoModels />
      )}
    </Warning>
  );
}
