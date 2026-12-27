import { endpoints, issueKey, TRASH_DAYS } from "@company/shared";
import type { IssueStatus, IssueSummary, Member, TrashedIssue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { CircleDot, Plus, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/buttons";
import { EmptyState, Loaded } from "@/components/feedback";
import { AssigneeIcon, PriorityIcon, StatusIcon } from "@/components/issues/icons";
import { NewIssueDialog } from "@/components/issues/new-issue-dialog";
import type { IssueStart } from "@/components/issues/new-issue-dialog";
import { Screen } from "@/components/screen";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { call } from "@/lib/api";
import {
  NOBODY,
  formatDay,
  groupsIn,
  issuePath,
  issuesPath,
  priorityName,
  statusName,
  useIssueView,
  viewName,
} from "@/lib/issues";
import type { View } from "@/lib/issues";
import { explain } from "@/lib/messages";
import { issuesQuery, peopleQuery, trashedIssuesQuery, useChange } from "@/lib/queries";
import { useShell } from "@/hooks/use-shell";

export function IssuesScreen() {
  const view = useIssueView();
  return view === "trash" ? <IssueTrash /> : <IssueView view={view} />;
}

function IssueView({ view }: { view: View }) {
  const { me, workspace } = useShell();
  const query = useQuery(issuesQuery(workspace.id));
  const people = useQuery(peopleQuery(workspace.id));
  const [start, setStart] = useState<IssueStart | null>(null);
  const add = (status: IssueStatus) => {
    setStart({ status, assigneeId: view === "mine" ? me.user.id : null });
  };
  const newIssue = (
    <Button
      size="sm"
      onClick={() => {
        add(view === "backlog" ? "backlog" : "todo");
      }}
    >
      <Plus aria-hidden data-icon="inline-start" />
      New issue
    </Button>
  );
  return (
    <>
      <Screen
        isFilled
        title={viewName[view]}
        workspace={workspace.name}
        trail={[{ label: "Issues", to: issuesPath(workspace.id) }]}
        actions={newIssue}
      >
        <div className="h-full overflow-y-auto">
          <Loaded query={query}>
            {({ issues }) => {
              const groups = groupsIn(view, issues, me.user.id);
              return groups.length > 0 ? (
                groups.map((group) => (
                  <Group
                    key={group.status}
                    {...group}
                    view={view}
                    members={people.data?.members ?? []}
                    onAdd={add}
                  />
                ))
              ) : (
                <EmptyState
                  icon={CircleDot}
                  title="No issues here"
                  body={
                    view === "mine"
                      ? "Open issues assigned to you show up here."
                      : "An issue is one thing to get done. Everyone in this workspace sees it."
                  }
                />
              );
            }}
          </Loaded>
        </div>
      </Screen>
      {start ? (
        <NewIssueDialog
          start={start}
          view={view}
          onClose={() => {
            setStart(null);
          }}
        />
      ) : null}
    </>
  );
}

function Group({
  status,
  issues,
  view,
  members,
  onAdd,
}: {
  status: IssueStatus;
  issues: Array<IssueSummary>;
  view: View;
  members: Array<Member>;
  onAdd: (status: IssueStatus) => void;
}) {
  const name = statusName[status];
  return (
    <section aria-label={name}>
      <div className="flex h-10 items-center gap-3 bg-muted/60 pr-2 pl-4 text-sm">
        <StatusIcon status={status} />
        <h2 className="font-medium">{name}</h2>
        <span className="text-muted-foreground tabular-nums">{issues.length}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label={`New issue in ${name}`}
          title={`New issue in ${name}`}
          onClick={() => {
            onAdd(status);
          }}
        >
          <Plus aria-hidden />
        </Button>
      </div>
      <ul className="divide-y">
        {issues.map((issue) => (
          <Row key={issue.id} issue={issue} view={view} members={members} />
        ))}
      </ul>
    </section>
  );
}

/** The words for the icons are for a screen reader. */
function Row({
  issue,
  view,
  members,
}: {
  issue: IssueSummary;
  view: View;
  members: Array<Member>;
}) {
  const { workspace } = useShell();
  const { number, title, status, priority, dueOn } = issue;
  // The list does not hear of a new name. Whoever left has only the one it knows.
  const assignee =
    members.find(({ userId }) => userId === issue.assignee?.userId) ?? issue.assignee;
  return (
    <li>
      <Link
        to={issuePath(workspace.id, number, view)}
        className="flex h-11 items-center gap-3 px-4 text-sm outline-none hover:bg-muted/40 focus-visible:bg-muted"
      >
        <span className="max-sm:hidden" title={priorityName[priority]}>
          <PriorityIcon priority={priority} />
        </span>
        <span className="sr-only">{priorityName[priority]}</span>
        <span className="min-w-16 shrink-0 text-muted-foreground tabular-nums">
          {issueKey(workspace.issuePrefix, number)}
        </span>
        <StatusIcon status={status} />
        <span className="sr-only">{statusName[status]}</span>
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {dueOn ? (
          <span className="shrink-0 text-muted-foreground max-sm:hidden">
            <span className="sr-only">Due </span>
            {formatDay(dueOn)}
          </span>
        ) : null}
        <span title={assignee?.name ?? NOBODY}>
          <AssigneeIcon name={assignee?.name} />
        </span>
        <span className="sr-only">{assignee?.name ?? NOBODY}</span>
      </Link>
    </li>
  );
}

const lifetime = `Issues are deleted for good ${TRASH_DAYS} days after they were moved here.`;

function IssueTrash() {
  const { workspace } = useShell();
  return (
    <Screen
      title={viewName.trash}
      workspace={workspace.name}
      trail={[{ label: "Issues", to: issuesPath(workspace.id) }]}
    >
      <Loaded query={useQuery(trashedIssuesQuery(workspace.id))}>
        {(issues) =>
          issues.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">{lifetime}</p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Issue</TableHead>
                    <TableHead>Time left</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {issues.map((issue) => (
                    <TrashRow key={issue.id} issue={issue} />
                  ))}
                </TableBody>
              </Table>
            </>
          ) : (
            <EmptyState icon={Trash2} title="Trash is empty" body={lifetime} />
          )
        }
      </Loaded>
    </Screen>
  );
}

function TrashRow({ issue: { number, title, daysLeft } }: { issue: TrashedIssue }) {
  const { workspace } = useShell();
  const key = issueKey(workspace.issuePrefix, number);
  return (
    <TableRow>
      <TableCell className="max-w-32 truncate sm:max-w-96">
        <span className="mr-2 text-muted-foreground tabular-nums">{key}</span>
        {title}
      </TableCell>
      <TableCell>{daysLeft === 1 ? "1 day" : `${daysLeft} days`} left</TableCell>
      <TableCell className="text-right">
        <RestoreIssue number={number} isInRow />
      </TableCell>
    </TableRow>
  );
}

export function RestoreIssue({ number, isInRow = false }: { number: number; isInRow?: boolean }) {
  const { workspace } = useShell();
  const key = issueKey(workspace.issuePrefix, number);
  const restore = useChange(workspace.id, () =>
    call(endpoints.restoreIssue, { workspaceId: workspace.id, number: String(number) }, null),
  );
  return (
    <PendingButton
      icon={Undo2}
      variant={isInRow ? "outline" : "default"}
      size={isInRow ? "sm" : "default"}
      aria-label={`Restore ${key}`}
      pending={restore.isPending}
      onClick={() => {
        // Not `mutate`, whose callbacks end with this button.
        toast.promise(restore.mutateAsync(), {
          success: `${key} is back in the lists.`,
          error: explain,
        });
      }}
    >
      Restore
    </PendingButton>
  );
}
