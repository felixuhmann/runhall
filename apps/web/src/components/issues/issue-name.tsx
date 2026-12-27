import { issueKey } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { StatusIcon } from "@/components/issues/icons";
import { useShell } from "@/hooks/use-shell";
import { statusName } from "@/lib/issues";
import { issuesQuery } from "@/lib/queries";

const REFRESH_MS = 5000;

/** What an issue is called now and how it stands. A link shows this without words of its own. */
export function IssueName({ number }: { number: number }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { data } = useQuery({ ...issuesQuery(workspace.id), refetchInterval: false });
  // A thread can hold many of these. Whoever comes first asks, and the others find a fresh list.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void client.prefetchQuery({ ...issuesQuery(workspace.id), staleTime: REFRESH_MS - 500 });
      }
    }, REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [client, workspace.id]);
  const issue = data?.issues.find((it) => it.number === number);
  if (!issue) {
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
      {issueKey(workspace.issuePrefix, number)} {issue.title}
    </>
  );
}
