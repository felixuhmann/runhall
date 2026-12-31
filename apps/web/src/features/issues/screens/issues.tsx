import { issueKey } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Screen } from "@/components/common/screen";
import { TrashList } from "@/components/common/trash";
import { TableCell } from "@/components/ui/table";
import { trashedIssuesQuery } from "@/features/issues/api/queries";
import { IssueView } from "@/features/issues/components/issue-view";
import { RestoreIssue } from "@/features/issues/components/restore-issue";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import { issuesPath } from "@/features/issues/model/address";
import { viewName } from "@/features/issues/model/wording";
import { useShell } from "@/hooks/use-shell";

export function IssuesScreen() {
  const list = useIssueList();
  const { view, saved } = list.address;
  return view === "trash" ? <IssueTrash /> : <IssueView key={saved ?? view} list={list} />;
}

function IssueTrash() {
  const { workspace } = useShell();
  return (
    <Screen title={viewName.trash} trail={[{ label: "Issues", to: issuesPath(workspace.id) }]}>
      <TrashList
        query={useQuery(trashedIssuesQuery(workspace.id))}
        what="Issues"
        columns={["Issue"]}
        cells={({ number, title }) => (
          <TableCell className="max-w-32 truncate sm:max-w-96">
            <span className="mr-2 text-muted-foreground tabular-nums">
              {issueKey(workspace.issuePrefix, number)}
            </span>
            {title}
          </TableCell>
        )}
        actions={({ number }) => <RestoreIssue number={number} isSmall />}
      />
    </Screen>
  );
}
