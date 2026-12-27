import { issueKey, statusName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { StatusIcon } from "@/components/issues/icons";
import { useShell } from "@/hooks/use-shell";
import { issuesQuery } from "@/lib/queries";

/** What an issue is called now and how it stands. A link shows this without words of its own. */
export function IssueName({ number }: { number: number }) {
  const { workspace } = useShell();
  const { data } = useQuery(issuesQuery(workspace.id));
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
