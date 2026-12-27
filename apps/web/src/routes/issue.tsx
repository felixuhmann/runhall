import { issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Link2, MoreHorizontal, Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Suspense, lazy, useEffect, useEffectEvent, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Boundary } from "@/components/boundary";
import { LinkButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import type { IssueDraft } from "@/components/editor/issue-editor";
import { IssueLayout } from "@/components/editor/issue-layout";
import { SaveStatus } from "@/components/editor/save-status";
import { EmptyState, Loading, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { Activity } from "@/components/issues/activity";
import { Properties } from "@/components/issues/properties";
import { Relations } from "@/components/issues/relations";
import { RestoreIssue } from "@/components/issues/restore-issue";
import { SubIssues } from "@/components/issues/sub-issues";
import { LeaveGuard } from "@/components/leave-guard";
import { Markdown } from "@/components/markdown";
import { Screen } from "@/components/screen";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api";
import { CommentDrafts } from "@/lib/comments";
import { issuePath, issuesPath, placeIn, useIssueView, viewName } from "@/lib/issues";
import type { View } from "@/lib/issues";
import { allOf } from "@/lib/leaving";
import {
  issueQuery,
  issuesQuery,
  readIssue,
  trashedIssuesQuery,
  useTrashIssue,
} from "@/lib/queries";
import { LoadedScreen } from "@/routes/shell";

const IssueEditor = lazy(() => import("@/components/editor/issue-editor"));

export function IssueScreen() {
  const { workspace } = useShell();
  const { number = "" } = useParams();
  const query = useQuery(issueQuery(workspace.id, number));
  const [draftOf, setDraftOf] = useState<string | null>(null);
  const [commentOf, setCommentOf] = useState<string | null>(null);
  // Text that is saved nowhere stays, so that its writer can still copy it.
  const isKept = [draftOf, commentOf].includes(number) && query.data !== undefined;
  const gone = codeOf(query.error) === "not_found" ? query.error : null;
  if (gone && !isKept) {
    return <MissingIssue number={number} />;
  }
  return (
    <LoadedScreen query={isKept ? { ...query, error: null } : query} workspace={workspace}>
      {(issue) => (
        <IssueView
          key={issue.id}
          issue={issue}
          gone={gone}
          onDraft={(isUnsaved) => {
            setDraftOf(isUnsaved ? number : null);
          }}
          onComment={(isUnsaved) => {
            setCommentOf(isUnsaved ? number : null);
          }}
        />
      )}
    </LoadedScreen>
  );
}

/** An issue in Trash can come back. The rest is out of reach. */
function MissingIssue({ number }: { number: string }) {
  const { workspace } = useShell();
  const { data, isPending } = useQuery(trashedIssuesQuery(workspace.id));
  const trashed = data?.find((issue) => String(issue.number) === number);
  return (
    <Screen>
      {trashed ? (
        <EmptyState
          icon={Trash2}
          title={
            <Heading title={`${issueKey(workspace.issuePrefix, trashed.number)} is in Trash`} />
          }
          body={trashed.title}
        >
          <RestoreIssue number={trashed.number} />
        </EmptyState>
      ) : isPending ? (
        <Loading />
      ) : (
        <Unavailable workspace={workspace} />
      )}
    </Screen>
  );
}

/**
 * Whoever looks at an issue has seen its news. Only up to what is on the screen, so what came since
 * stays news. Each time the issue loads it tries again what failed.
 */
function MarkSeen({ issue: { id, number, news, seen } }: { issue: Issue }) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const { dataUpdatedAt } = useQuery(issueQuery(workspace.id, String(number)));
  const isNew = seen !== null && seen < news;
  useEffect(() => {
    if (!isNew) {
      return;
    }
    const look = () => {
      if (document.visibilityState === "visible") {
        readIssue(client, workspace.id, { id, number }, news).catch(() => undefined);
      }
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
    };
  }, [client, workspace.id, id, number, news, isNew, dataUpdatedAt]);
  return null;
}

function IssueView({
  issue,
  gone,
  onDraft,
  onComment,
}: {
  issue: Issue;
  gone: Error | null;
  /** Tells whether its text is not saved. */
  onDraft: (isUnsaved: boolean) => void;
  /** Tells whether there is a comment that is not sent. */
  onComment: (isUnsaved: boolean) => void;
}) {
  const { workspace } = useShell();
  const chosen = useIssueView();
  const view = chosen === "trash" ? "active" : chosen;
  const [draft, setDraft] = useState<IssueDraft | null>(null);
  const [comments] = useState(() => new CommentDrafts(onComment));
  const forget = useEffectEvent(() => {
    onComment(false);
  });
  useEffect(() => forget, []);
  const autosave = draft?.autosave;
  const unsaved = useMemo(
    () => allOf(autosave ? [autosave, comments] : [comments]),
    [autosave, comments],
  );
  const reading = (
    <>
      <p className="text-3xl font-semibold tracking-tight wrap-anywhere">{issue.title}</p>
      <div className="page-text min-h-24">
        <Markdown workspaceId={workspace.id} text={issue.body} />
      </div>
    </>
  );
  return (
    <Screen
      isFilled
      title={issueKey(workspace.issuePrefix, issue.number)}
      workspace={workspace.name}
      trail={[
        { label: "Issues", to: issuesPath(workspace.id) },
        { label: viewName[view], to: issuesPath(workspace.id, view) },
      ]}
      actions={
        <>
          {draft ? <SaveStatus state={draft.state} /> : null}
          <Actions issue={issue} view={view} save={autosave?.flush} />
        </>
      }
    >
      <LeaveGuard draft={unsaved} />
      <MarkSeen issue={issue} />
      <IssueLayout
        text={
          <>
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
                <IssueEditor issue={issue} gone={gone} onDraft={onDraft} onState={setDraft} />
              </Suspense>
            </Boundary>
            <SubIssues issue={issue} view={view} />
          </>
        }
        properties={
          <>
            <Properties issue={issue} view={view} />
            <Relations issue={issue} view={view} />
          </>
        }
        activity={<Activity issue={issue} drafts={comments} />}
      />
    </Screen>
  );
}

function Actions({
  issue: { number },
  view,
  save,
}: {
  issue: Issue;
  view: View;
  /** Saves the text at once and tells whether that worked. Absent while nobody can write. */
  save: (() => Promise<boolean>) | undefined;
}) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const { data } = useQuery(issuesQuery(workspace.id));
  const [isTrashing, setIsTrashing] = useState(false);
  const trash = useTrashIssue(workspace.id, number);
  const key = issueKey(workspace.issuePrefix, number);
  // What someone just wrote goes to Trash with the issue, so that restoring it brings that back.
  const askToTrash = async () => {
    if (!save || (await save())) {
      setIsTrashing(true);
    } else {
      toast.error(`${key} stays here, because its text is not saved.`);
    }
  };
  const place = data ? placeIn(view, data.issues, me.user.id, number) : null;
  return (
    <>
      {place ? (
        <>
          <span className="text-sm text-muted-foreground tabular-nums max-sm:hidden">
            {place.position} of {place.count}
          </span>
          <Neighbour label="Previous issue" icon={ChevronUp} number={place.previous} view={view} />
          <Neighbour label="Next issue" icon={ChevronDown} number={place.next} view={view} />
        </>
      ) : null}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Copy link"
        title="Copy link"
        onClick={() => {
          void navigator.clipboard
            .writeText(location.origin + issuePath(workspace.id, number))
            .then(() => toast.success("Link copied."));
        }}
      >
        <Link2 aria-hidden />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label="More actions" />}
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem variant="destructive" onClick={() => void askToTrash()}>
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Confirm
        isOpen={isTrashing}
        onOpenChange={setIsTrashing}
        icon={Trash2}
        title={`Move ${key} to Trash?`}
        body="It leaves every list right away. You can restore it for 30 days."
        action="Move to Trash"
        mutation={trash}
        onDone={() => {
          toast.success(`${key} is in Trash.`);
          void navigate(issuesPath(workspace.id, view), { replace: true });
        }}
      />
    </>
  );
}

function Neighbour({
  label,
  icon: Icon,
  number,
  view,
}: {
  label: string;
  icon: LucideIcon;
  number: number | undefined;
  view: View;
}) {
  const { workspace } = useShell();
  return number === undefined ? (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} disabled>
      <Icon aria-hidden />
    </Button>
  ) : (
    <LinkButton
      icon={Icon}
      variant="ghost"
      size="icon-sm"
      title={label}
      to={issuePath(workspace.id, number, view)}
    >
      <span className="sr-only">{label}</span>
    </LinkButton>
  );
}
