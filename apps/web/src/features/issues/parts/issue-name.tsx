import { issueKey, statusName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { issuesQuery } from "@/features/issues/api/queries";
import { StatusIcon } from "@/features/issues/parts/icons";
import { useShell } from "@/hooks/use-shell";

/**
 * What an issue is called now and how it stands. A link shows this without words of its own. All links
 * ask together, because each answer starts the time to the next question again for every one of them.
 */
export function IssueName({ number }: { number: number }) {
  const { workspace } = useShell();
  const { data } = useQuery({ ...issuesQuery(workspace.id), staleTime: 5000 });
  const issue = data?.issues.find((it) => it.number === number);
  if (!data || !issue) {
    return data ? "An issue that is gone" : "…";
  }
  const status = statusName[issue.status];
  return (
    <>
      <span
        role="img"
        aria-label={status}
        title={status}
        className="mr-1 inline-block align-text-bottom"
      >
        <StatusIcon status={issue.status} />
      </span>
      {issueKey(data.issuePrefix, number)} {issue.title}
    </>
  );
}
