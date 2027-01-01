import { issueKey } from "@company/shared";
import { toast } from "sonner";
import { useIssueEdits } from "@/features/issues/api/mutations";
import type { IssueEdit, RefusedEdit } from "@/features/issues/api/mutations";
import { useShell } from "@/hooks/use-shell";

const untilClosed = { duration: Infinity, closeButton: true };

/** Changes issues and says which changes were refused, wherever the person is by then. */
export function useEdits() {
  const { workspace } = useShell();
  const { edits: sent, running } = useIssueEdits(workspace);
  const sentence = ({ issue, reason }: RefusedEdit) =>
    `${issueKey(workspace.issuePrefix, issue.number)}: ${reason}`;
  const edit = async (edits: Array<IssueEdit>): Promise<Array<RefusedEdit>> => {
    const refused = edits.length > 0 ? await sent.mutateAsync(edits) : [];
    const [first] = refused;
    if (first && edits.length === 1) {
      toast.error(sentence(first), untilClosed);
    } else if (first) {
      toast.error(`${edits.length - refused.length} of ${edits.length} saved`, {
        ...untilClosed,
        description: (
          <ul className="grid max-h-48 gap-1 overflow-y-auto">
            {refused.map((each) => (
              <li key={each.issue.id}>{sentence(each)}</li>
            ))}
          </ul>
        ),
      });
    }
    return refused;
  };
  return { edit, running, isPending: sent.isPending };
}
