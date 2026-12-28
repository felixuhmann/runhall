import { issueKey } from "@company/shared";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useShell } from "@/hooks/use-shell";
import { describeFollowing } from "@/lib/issues";
import { issuesQuery, useIssueEdits } from "@/lib/queries";
import type { IssueEdit, RefusedEdit } from "@/lib/queries";

const untilClosed = { duration: Infinity, closeButton: true };

/** Changes issues and says which changes were refused, wherever the person is by then. */
export function useEdits() {
  const { workspace } = useShell();
  const client = useQueryClient();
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
    const list = client.getQueryData(issuesQuery(workspace.id).queryKey);
    const failed = new Set(refused.map(({ issue }) => issue.id));
    const followed =
      list &&
      describeFollowing(
        edits.filter(({ issue }) => !failed.has(issue.id)),
        list,
      );
    if (followed) {
      toast.info(followed);
    }
    return refused;
  };
  return { edit, running };
}
