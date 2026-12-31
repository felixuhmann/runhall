import { issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Link2, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { Suspense, lazy, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Boundary } from "@/components/common/boundary";
import { Confirm } from "@/components/common/confirm";
import { DetailLayout } from "@/components/common/detail-layout";
import { EmptyState, Loading, Unavailable } from "@/components/common/feedback";
import { Heading } from "@/components/common/heading";
import { LeaveGuard } from "@/components/common/leave-guard";
import { LoadedScreen } from "@/components/common/loaded-screen";
import { Neighbours } from "@/components/common/neighbours";
import { Screen } from "@/components/common/screen";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CommentDrafts } from "@/features/comments/model/comments";
import { companyQuery } from "@/features/customers/api/queries";
import { customersPath, salesPath } from "@/features/customers/model/address";
import { ContactRow } from "@/features/customers/parts/contact-row";
import { dealQuery } from "@/features/deals/api/queries";
import { Markdown } from "@/features/editor/parts/markdown";
import { SaveStatus } from "@/features/editor/parts/save-status";
import { SeeNews } from "@/features/inbox/parts/see-news";
import { useTrashIssue } from "@/features/issues/api/mutations";
import { issueQuery, trashedIssuesQuery } from "@/features/issues/api/queries";
import { Activity } from "@/features/issues/components/activity";
import { ChangeDialog, changeKeys } from "@/features/issues/components/change-dialog";
import type { Changed } from "@/features/issues/components/change-dialog";
import { copyLink } from "@/features/issues/components/copy-link";
import type { IssueDraft } from "@/features/issues/components/issue-editor";
import { NewIssueDialog } from "@/features/issues/components/new-issue-dialog";
import { Properties } from "@/features/issues/components/properties";
import { Relations } from "@/features/issues/components/relations";
import { RestoreIssue } from "@/features/issues/components/restore-issue";
import { SubIssues } from "@/features/issues/components/sub-issues";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import type { ShownIssues } from "@/features/issues/hooks/use-issue-list";
import { issuePath, issuesPath, viewOf } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import { placesOf, titleOf } from "@/features/issues/model/arrangement";
import { placeIn } from "@/features/issues/model/move";
import { startIn } from "@/features/issues/model/start";
import { useEdits } from "@/features/issues/parts/use-edits";
import { projectsPath } from "@/features/projects/model/address";
import { WorkThreads } from "@/features/threads/parts/work-threads";
import { useKeys } from "@/hooks/use-keys";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/refusal";

const IssueEditor = lazy(() => import("@/features/issues/components/issue-editor"));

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
    <LoadedScreen query={query} isKept={isKept}>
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
      trail={[
        project
          ? { label: "Projects", to: projectsPath(workspace.id) }
          : company
            ? { label: "Companies", to: customersPath(workspace.id, "company") }
            : address.fromSales
              ? { label: "Sales", to: salesPath(workspace.id) }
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
      <SeeIssueNews issue={issue} />
      <DetailLayout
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

/** Whoever follows up has them at hand. */
function ContactsOfDeal({ dealId }: { dealId: string }) {
  const { workspace } = useShell();
  const { data: { contacts, mainContact } = { contacts: [], mainContact: null } } = useQuery(
    dealQuery(workspace.id, dealId),
  );
  return contacts.length > 0 ? (
    <section aria-label="Contacts of the deal" className="mt-6 grid content-start gap-1 text-sm">
      <h2 className="text-muted-foreground">Contacts of the deal</h2>
      <ul className="grid gap-1">
        {contacts.map((contact) => (
          <ContactRow key={contact.id} contact={contact} isMain={contact.id === mainContact?.id} />
        ))}
      </ul>
    </section>
  ) : null;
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
  const pathOf = (to: number | undefined) =>
    to === undefined ? undefined : issuePath(workspace.id, to, address);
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
  });
  return (
    <>
      {place ? (
        <Neighbours
          what="issue"
          position={place.position}
          count={place.count}
          previous={pathOf(place.previous)}
          next={pathOf(place.next)}
        />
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
          start={startIn(address, { me: me.user.id, today: list.looker.today })}
          isFollowUp={address.fromSales}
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
          places={placesOf(issue)}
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
