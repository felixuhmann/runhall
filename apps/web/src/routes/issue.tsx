import { issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Link2, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Suspense, lazy, useEffect, useState } from "react";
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
import { ChangeDialog, changeKeys } from "@/components/issues/change-dialog";
import type { Changed } from "@/components/issues/change-dialog";
import { copyLink } from "@/components/issues/copy-link";
import { Hint } from "@/components/issues/hint";
import { IssueThreads } from "@/components/issues/issue-threads";
import { NewIssueDialog } from "@/components/issues/new-issue-dialog";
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
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useEdits } from "@/hooks/use-edits";
import { useIssueList } from "@/hooks/use-issue-list";
import type { ShownIssues } from "@/hooks/use-issue-list";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api";
import { CommentDrafts } from "@/lib/comments";
import { issuePath, issuesPath, placeIn, startIn, titleOf, viewOf } from "@/lib/issues";
import type { IssueAddress } from "@/lib/issues";
import { customersPath } from "@/lib/customers";
import { useKeys } from "@/lib/keys";
import { projectsPath } from "@/lib/projects";
import {
  companyQuery,
  issueQuery,
  markIssueSeen,
  trashedIssuesQuery,
  useTrashIssue,
} from "@/lib/queries";
import { LoadedScreen } from "@/routes/shell";

const IssueEditor = lazy(() => import("@/components/editor/issue-editor"));

export function IssueScreen() {
  const { workspace } = useShell();
  const { number = "" } = useParams();
  const query = useQuery(issueQuery(workspace.id, number));
  const [hasDraft, setHasDraft] = useState(false);
  // Text that is saved nowhere stays, so that its writer can still copy it.
  const isKept = hasDraft && query.data !== undefined;
  const gone = codeOf(query.error) === "not_found" ? query.error : null;
  if (gone && !isKept) {
    return <MissingIssue number={number} />;
  }
  return (
    <LoadedScreen query={isKept ? { ...query, error: null } : query} workspace={workspace}>
      {(issue) => <IssueView key={issue.id} issue={issue} gone={gone} onDraft={setHasDraft} />}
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
function SeeNews({ issue: { id, number, news, seen } }: { issue: Issue }) {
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
        markIssueSeen(client, workspace.id, { id, number }, news).catch(() => undefined);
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
}: {
  issue: Issue;
  gone: Error | null;
  /** Tells whether something that someone wrote here is saved nowhere. */
  onDraft: (isUnsaved: boolean) => void;
}) {
  const { workspace } = useShell();
  const list = useIssueList();
  /** The one whose issues it was opened from. It can be in another one by now. */
  const project = issue.projects.find(({ id }) => id === list.address.fromProject);
  const { fromCompany } = list.address;
  const { data: company } = useQuery({
    ...companyQuery(workspace.id, fromCompany ?? ""),
    enabled: fromCompany !== null,
  });
  // Without a project or a company that went to Trash, so that the way back leads to a list.
  const address = {
    ...list.address,
    view: viewOf(list.address),
    fromProject: project?.id ?? null,
    fromCompany: company?.id ?? null,
  };
  const [draft, setDraft] = useState<IssueDraft | null>(null);
  const [hasText, setHasText] = useState(false);
  const [hasComment, setHasComment] = useState(false);
  const [comments] = useState(() => new CommentDrafts(setHasComment));
  const [hasNewIssue, setHasNewIssue] = useState(false);
  const isUnsaved = hasText || hasComment || hasNewIssue;
  useEffect(() => {
    onDraft(isUnsaved);
    return () => {
      onDraft(false);
    };
  }, [isUnsaved, onDraft]);
  const autosave = draft?.autosave;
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
        project
          ? { label: "Projects", to: projectsPath(workspace.id) }
          : company
            ? { label: "Companies", to: customersPath(workspace.id, "company") }
            : { label: "Issues", to: issuesPath(workspace.id) },
        {
          label: (project ?? company)?.name ?? titleOf(address, list.savedView),
          to: issuesPath(workspace.id, address),
        },
      ]}
      actions={
        <>
          {draft ? <SaveStatus state={draft.state} /> : null}
          <Actions
            issue={issue}
            list={list}
            address={address}
            save={autosave?.flush}
            onDraft={setHasNewIssue}
          />
        </>
      }
    >
      <LeaveGuard draft={comments.all} />
      <LeaveGuard draft={autosave} />
      <SeeNews issue={issue} />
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
                <IssueEditor issue={issue} gone={gone} onDraft={setHasText} onState={setDraft} />
              </Suspense>
            </Boundary>
            <SubIssues issue={issue} isGone={gone !== null} onDraft={setHasNewIssue} />
          </>
        }
        properties={
          <>
            <Properties issue={issue} saveText={autosave?.flush} />
            <Relations issue={issue} />
            <IssueThreads threads={issue.threads} />
          </>
        }
        activity={<Activity issue={issue} drafts={comments} saveText={autosave?.flush} />}
      />
    </Screen>
  );
}

function Actions({
  issue,
  list,
  address,
  save,
  onDraft,
}: {
  issue: Issue;
  list: ShownIssues;
  address: IssueAddress;
  /** Saves the text at once and tells whether that worked. Absent while nobody can write. */
  save: (() => Promise<boolean>) | undefined;
  /** Tells whether someone is writing a new issue. */
  onDraft: (isUnsaved: boolean) => void;
}) {
  const { me, workspace } = useShell();
  const { number, assignee } = issue;
  const navigate = useNavigate();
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
  const place = list.groups ? placeIn(list.groups, number) : null;
  const [isAdding, setIsAdding] = useState(false);
  const [asking, setAsking] = useState<{ what: Changed; issues: Array<Issue> } | null>(null);
  const { edit } = useEdits();
  const add = () => {
    setIsAdding(true);
  };
  const go = (to: number | undefined) => {
    if (to !== undefined) {
      void navigate(issuePath(workspace.id, to, address));
    }
  };
  useKeys({
    c: add,
    ...changeKeys((what) => {
      setAsking({ what, issues: [issue] });
    }),
    i: () => {
      if (assignee?.userId !== me.user.id) {
        void edit([
          {
            issue,
            input: { property: "assignee", from: assignee?.userId ?? null, to: me.user.id },
          },
        ]);
      }
    },
    j: () => {
      go(place?.next);
    },
    k: () => {
      go(place?.previous);
    },
  });
  return (
    <>
      {place ? (
        <>
          <span className="text-sm text-muted-foreground tabular-nums max-sm:hidden">
            {place.position} of {place.count}
          </span>
          <Neighbour
            label="Previous issue"
            shortcut="K"
            icon={ChevronUp}
            number={place.previous}
            address={address}
          />
          <Neighbour
            label="Next issue"
            shortcut="J"
            icon={ChevronDown}
            number={place.next}
            address={address}
          />
        </>
      ) : null}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Copy link"
        title="Copy link"
        onClick={() => void copyLink(workspace.id, number)}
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
          <DropdownMenuItem onClick={add}>
            <Plus />
            New issue
            <DropdownMenuShortcut aria-hidden>C</DropdownMenuShortcut>
          </DropdownMenuItem>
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
          void navigate(issuesPath(workspace.id, address), { replace: true });
        }}
      />
      {/* What a saved view asks for comes with the list. */}
      {isAdding && (list.isThere || list.query.data) ? (
        <NewIssueDialog
          start={startIn(address, me.user.id)}
          labels={issue.labels}
          projects={issue.projects}
          pathOf={list.pathOf}
          onDraft={onDraft}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
      {asking ? (
        <ChangeDialog
          {...asking}
          current={[issue]}
          members={list.members}
          labels={issue.labels}
          projects={issue.projects}
          names={list.names}
          onClose={() => {
            setAsking(null);
          }}
          onEdit={(edits) => void edit(edits)}
        />
      ) : null}
    </>
  );
}

function Neighbour({
  label,
  shortcut,
  icon: Icon,
  number,
  address,
}: {
  label: string;
  shortcut: string;
  icon: LucideIcon;
  number: number | undefined;
  address: IssueAddress;
}) {
  const { workspace } = useShell();
  return number === undefined ? (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={label} disabled>
      <Icon aria-hidden />
    </Button>
  ) : (
    <Hint label={label} shortcut={shortcut}>
      <LinkButton
        icon={Icon}
        variant="ghost"
        size="icon-sm"
        to={issuePath(workspace.id, number, address)}
      >
        <span className="sr-only">{label}</span>
      </LinkButton>
    </Hint>
  );
}
