import { TRASH_DAYS, issueKey } from "@company/shared";
import type { IssueSummary } from "@company/shared";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Confirm } from "@/components/common/confirm";
import type { RefusedEdit } from "@/features/issues/api/mutations";
import { useEdits } from "@/features/issues/parts/use-edits";
import { useShell } from "@/hooks/use-shell";

/** Asks before one issue or several go to Trash. */
export function TrashIssues({
  issues,
  onTrashed,
  onClose,
}: {
  issues: Array<IssueSummary>;
  /** Hears which of them were refused, also when the question is closed by then. */
  onTrashed: (refused: Array<RefusedEdit>) => void;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const { edit, isPending } = useEdits();
  const [first] = issues;
  const [what, leave, are, them] =
    first && issues.length === 1
      ? [issueKey(workspace.issuePrefix, first.number), "It leaves", "is", "it"]
      : [`${issues.length} issues`, "They leave", "are", "them"];
  const trash = async () => {
    const refused = await edit(issues.map((issue) => ({ issue, input: "trash" })));
    onTrashed(refused);
    if (refused.length === 0) {
      toast.success(`${what} ${are} in Trash.`);
    }
  };
  return (
    <Confirm
      isOpen
      onOpenChange={onClose}
      icon={Trash2}
      title={`Move ${what} to Trash?`}
      body={`${leave} every list right away. You can restore ${them} for ${TRASH_DAYS} days.`}
      action="Move to Trash"
      // A refusal is a notice of `useEdits`, so there is never an error to show here.
      mutation={{ mutateAsync: trash, isPending, error: null, reset: () => undefined }}
      onDone={onClose}
    />
  );
}
