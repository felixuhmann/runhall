import { issueKey } from "@company/shared";
import type { Inbox as Entries } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleDot } from "lucide-react";
import { useParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { inboxQuery } from "@/features/inbox/api/queries";
import { NewsOf } from "@/features/inbox/components/work-news";
import { issueNewsPath } from "@/features/inbox/model/inbox";
import { issuePath } from "@/features/issues/model/address";
import { useShell } from "@/hooks/use-shell";

/** Mounts again for each issue, so that its title gets the focus. */
export function IssueNewsScreen() {
  const { number = "" } = useParams();
  const { workspace } = useShell();
  const query = useQuery(inboxQuery(workspace.id));
  return (
    <LoadedScreen query={query}>
      {(inbox) => <NewsOfIssue key={number} inbox={inbox} number={Number(number)} />}
    </LoadedScreen>
  );
}

function NewsOfIssue({ inbox, number }: { inbox: Entries; number: number }) {
  const { workspace } = useShell();
  const findIn = ({ issues }: Entries) => issues.find(({ issue }) => issue.number === number);
  const news = findIn(inbox);
  return (
    <NewsOf
      path={issueNewsPath(workspace.id, number)}
      title={news && `${issueKey(workspace.issuePrefix, number)} ${news.issue.title}`}
      items={news?.items}
      target={news && { kind: "issue", id: news.issue.id, number }}
      isIn={(entries) => findIn(entries) !== undefined}
      gone="You have read it, or the issue is in Trash."
    >
      <LinkButton icon={CircleDot} to={issuePath(workspace.id, number)}>
        Open issue
      </LinkButton>
    </NewsOf>
  );
}
