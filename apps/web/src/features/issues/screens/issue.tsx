import { issueKey } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Link2, MoreHorizontal, Plus, Repeat, Trash2 } from "lucide-react";
import { Suspense, lazy, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Boundary } from "@/components/common/boundary";
import { Confirm } from "@/components/common/confirm";
import { DetailLayout } from "@/components/common/detail-layout";
import { IconButton } from "@/components/common/icon-button";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Neighbours } from "@/components/common/neighbours";
import { Screen } from "@/components/common/screen";
import { Shown } from "@/components/common/shown";
import { SideSection } from "@/components/common/side-section";
import { localTimeZone } from "@/components/common/time-zone";
import { InTrash } from "@/components/common/trash";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { repeatOf } from "@/features/issues/model/repeat";
import { startIn } from "@/features/issues/model/start";
import { useEdits } from "@/features/issues/parts/use-edits";
import { projectsPath } from "@/features/projects/model/address";
import { NewRoutine } from "@/features/routines/components/new-routine";
import { firstOf } from "@/features/routines/model/starts";
import { WorkThreads } from "@/features/threads/parts/work-threads";
import { useKeys } from "@/hooks/use-keys";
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

function IssueView({
  issue,
  gone,
}: {
  issue: Issue;
  /** Why it can no longer be read, while something that someone wrote here is saved nowhere. */
  gone: Error | null;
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
  const [comments] = useState(() => new CommentDrafts(() => undefined));
  const autosave = draft?.autosave;
  const reading = (
    <>
      <p className="text-3xl font-semibold tracking-tight wrap-anywhere">{issue.title}</p>
      <div className="min-h-24">
        <Markdown isPage workspaceId={workspace.id} text={issue.body} />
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
          <Actions issue={issue} list={list} address={address} save={autosave?.flush} />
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
                <IssueEditor issue={issue} gone={gone} onState={setDraft} />
              </Suspense>
            </Boundary>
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

/** Whoever follows up has them at hand. */
function ContactsOfDeal({ dealId }: { dealId: string }) {
  const { workspace } = useShell();
  const { data: { contacts, mainContact } = { contacts: [], mainContact: null } } = useQuery(
    dealQuery(workspace.id, dealId),
  );
  return contacts.length > 0 ? (
    <SideSection label="Contacts of the deal">
      <ul className="grid gap-1">
        {contacts.map((contact) => (
          <ContactRow key={contact.id} contact={contact} isMain={contact.id === mainContact?.id} />
        ))}
      </ul>
    </SideSection>
  ) : null;
}

function Actions({
  issue,
  list,
  address,
  save,
}: {
  issue: Issue;
  list: ShownIssues;
  address: IssueAddress;
  /** Saves the text at once and tells whether that worked. Absent while nobody can write. */
  save: (() => Promise<boolean>) | undefined;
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
  const [isRepeating, setIsRepeating] = useState(false);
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
      <IconButton label="Copy link" onClick={() => void copyLink(workspace.id, number)}>
        <Link2 aria-hidden />
      </IconButton>
      <DropdownMenu>
        <DropdownMenuTrigger render={<IconButton label="More actions" />}>
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem onClick={add}>
            <Plus />
            New issue
            <DropdownMenuShortcut aria-hidden>C</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              setIsRepeating(true);
            }}
          >
            <Repeat />
            Repeat…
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
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
      {isRepeating ? (
        <NewRoutine
          start={{
            ...repeatOf(key, issue),
            when: [firstOf("week", { day: "", timeZone: localTimeZone })],
          }}
          onClose={() => {
            setIsRepeating(false);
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
