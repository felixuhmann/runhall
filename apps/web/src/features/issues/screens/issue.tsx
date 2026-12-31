import { issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Suspense, lazy, useState } from "react";
import { useParams } from "react-router";
import { Boundary } from "@/components/common/boundary";
import { DetailLayout } from "@/components/common/detail-layout";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Screen } from "@/components/common/screen";
import { Shown } from "@/components/common/shown";
import { InTrash } from "@/components/common/trash";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CommentDrafts } from "@/features/comments/model/comments";
import { Markdown } from "@/features/editor/parts/markdown";
import { SaveStatus } from "@/features/editor/parts/save-status";
import { SeeNews } from "@/features/inbox/parts/see-news";
import { issueQuery, trashedIssuesQuery } from "@/features/issues/api/queries";
import { Activity } from "@/features/issues/components/activity";
import { ContactsOfDeal } from "@/features/issues/components/contacts-of-deal";
import { IssueActions } from "@/features/issues/components/issue-actions";
import type { IssueDraft } from "@/features/issues/components/issue-editor";
import { Properties } from "@/features/issues/components/properties";
import { Relations } from "@/features/issues/components/relations";
import { RestoreIssue } from "@/features/issues/components/restore-issue";
import { SubIssues } from "@/features/issues/components/sub-issues";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import { useWayBack } from "@/features/issues/hooks/use-way-back";
import { WorkThreads } from "@/features/threads/parts/work-threads";
import { useShell } from "@/hooks/use-shell";

const IssueEditor = lazy(() => import("@/features/issues/components/issue-editor"));

export function IssueScreen() {
  const { workspace } = useShell();
  const { number = "" } = useParams();
  return (
    <Shown query={issueQuery(workspace.id, number)} missing={<MissingIssue number={number} />}>
      {(issue, gone) => <IssueView key={issue.id} issue={issue} gone={gone} />}
    </Shown>
  );
}

function MissingIssue({ number }: { number: string }) {
  const { workspace } = useShell();
  return (
    <InTrash
      query={useQuery(trashedIssuesQuery(workspace.id))}
      isIt={(issue) => String(issue.number) === number}
    >
      {(issue) => ({
        name: issueKey(workspace.issuePrefix, issue.number),
        body: issue.title,
        restore: <RestoreIssue number={issue.number} />,
      })}
    </InTrash>
  );
}

function SeeIssueNews({ issue: { id, number, news, seen } }: { issue: Issue }) {
  const { workspace } = useShell();
  const { dataUpdatedAt } = useQuery(issueQuery(workspace.id, String(number)));
  return (
    <SeeNews
      target={{ kind: "issue", id, number }}
      news={news}
      seen={seen}
      loadedAt={dataUpdatedAt}
    />
  );
}

interface Opened {
  issue: Issue;
  /** Why it can no longer be read, while something that someone wrote here is saved nowhere. */
  gone: Error | null;
}

function IssueView({ issue, gone }: Opened) {
  const { workspace } = useShell();
  const list = useIssueList();
  const { address, trail } = useWayBack(issue, list);
  const [draft, setDraft] = useState<IssueDraft | null>(null);
  const [comments] = useState(() => new CommentDrafts(() => undefined));
  const autosave = draft?.autosave;
  return (
    <Screen
      isFilled
      title={issueKey(workspace.issuePrefix, issue.number)}
      trail={trail}
      actions={
        <>
          {draft ? <SaveStatus state={draft.state} /> : null}
          <IssueActions issue={issue} list={list} address={address} save={autosave?.flush} />
        </>
      }
    >
      <LeaveGuard draft={comments.all} />
      <LeaveGuard draft={autosave} />
      <SeeIssueNews issue={issue} />
      <DetailLayout
        text={
          <>
            <EditedText issue={issue} gone={gone} onState={setDraft} />
            <SubIssues issue={issue} isGone={gone !== null} />
          </>
        }
        properties={
          <>
            <Properties issue={issue} saveText={autosave?.flush} />
            {issue.dealId ? <ContactsOfDeal dealId={issue.dealId} /> : null}
            <Relations issue={issue} />
            <WorkThreads threads={issue.threads} />
          </>
        }
        activity={<Activity issue={issue} drafts={comments} saveText={autosave?.flush} />}
      />
    </Screen>
  );
}

/** The editor, or only the text for as long as that loads and when it cannot. */
function EditedText({ issue, gone, onState }: Opened & { onState: (draft: IssueDraft) => void }) {
  const { workspace } = useShell();
  const reading = (
    <>
      <p className="text-3xl font-semibold tracking-tight wrap-anywhere">{issue.title}</p>
      <div className="min-h-24">
        <Markdown isPage workspaceId={workspace.id} text={issue.body} />
      </div>
    </>
  );
  return (
    <Boundary
      resetKey={issue.id}
      fallback={() => (
        <>
          <Alert role="note">
            <AlertDescription>
              The editor did not load, so you can only read. Reload the window to try again.
            </AlertDescription>
          </Alert>
          {reading}
        </>
      )}
    >
      <Suspense fallback={reading}>
        <IssueEditor issue={issue} gone={gone} onState={onState} />
      </Suspense>
    </Boundary>
  );
}
