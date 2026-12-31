import { TRASH_DAYS, dayIn, dueGroup, flat, issueKey } from "@company/shared";
import type { ArrangedGroup, IssueSummary, KeptView, TrashedIssue } from "@company/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bookmark, CalendarClock, CircleDot, ListFilter, Plus, Trash2, X, Zap } from "lucide-react";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { toast } from "sonner";
import { LinkButton } from "@/components/common/buttons";
import { Confirm } from "@/components/common/confirm";
import { EmptyState, Loaded } from "@/components/common/feedback";
import { Hint } from "@/components/common/hint";
import { Screen } from "@/components/common/screen";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { IssueEdit } from "@/features/issues/api/mutations";
import { trashedIssuesQuery } from "@/features/issues/api/queries";
import { ChangeDialog, changeKeys } from "@/features/issues/components/change-dialog";
import type { Changed } from "@/features/issues/components/change-dialog";
import { IssueBoard, IssueList, LIST } from "@/features/issues/components/issue-groups";
import type { Items } from "@/features/issues/components/issue-item";
import { NewIssueDialog } from "@/features/issues/components/new-issue-dialog";
import { RestoreIssue } from "@/features/issues/components/restore-issue";
import { SelectionBar } from "@/features/issues/components/selection-bar";
import { Toolbar } from "@/features/issues/components/toolbar";
import { useIssueList } from "@/features/issues/hooks/use-issue-list";
import type { ShownIssues } from "@/features/issues/hooks/use-issue-list";
import { isWithinScope, issuesPath, withoutFilters } from "@/features/issues/model/address";
import { hasFilter, titleOf } from "@/features/issues/model/arrangement";
import { moveIssue } from "@/features/issues/model/move";
import { startIn } from "@/features/issues/model/start";
import type { Within } from "@/features/issues/model/start";
import { viewName, whyGiven } from "@/features/issues/model/wording";
import { useEdits } from "@/features/issues/parts/use-edits";
import { ViewActions } from "@/features/views/parts/view-actions";
import { SaveViewDialog } from "@/features/views/parts/view-dialogs";
import { useDrag } from "@/hooks/use-drag";
import { useFocused } from "@/hooks/use-focused";
import { useKeys } from "@/hooks/use-keys";
import { useShell } from "@/hooks/use-shell";
import { useShown } from "@/hooks/use-shown";

export function IssuesScreen() {
  const list = useIssueList();
  const { view, saved } = list.address;
  return view === "trash" ? <IssueTrash /> : <IssueView key={saved ?? view} list={list} />;
}

const nothing: Array<ArrangedGroup> = [];
const issuesIn = ({ issues }: ArrangedGroup) => issues;

/** So many columns of a board fill a wide screen. Those after them draw their cards as they come near. */
const NEAR = 8;

/** The issues of a view. `frame` stands around those of a project or a company, or the follow-ups. */
export function IssueView({
  list,
  frame,
}: {
  list: ShownIssues;
  frame?: Pick<ComponentProps<typeof Screen>, "title" | "trail"> & {
    tabs?: ReactNode;
    /** Stands behind the issues while nobody filters them, and can add one of a deal. */
    end?: (add: (dealId: string) => void) => ReactNode;
  };
}) {
  const { me, workspace } = useShell();
  const {
    address,
    isThere,
    savedView,
    change: changeAddress,
    query,
    groups = nothing,
    members,
    agents,
    labels,
    projects,
    deals,
    companies,
    looker,
    names,
    ties,
    pathOf,
  } = list;
  const { edit, running } = useEdits();
  const [adding, setAdding] = useState<{ within?: Within; dealId?: string } | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [saving, setSaving] = useState<KeptView | null>(null);
  const [asking, setAsking] = useState<{ what: Changed; issues: Array<IssueSummary> } | null>(null);
  const [trashing, setTrashing] = useState<Array<IssueSummary>>([]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const all = flat(groups);
  const selection = all.filter(({ id }) => chosen.has(id));
  const isLabelling = asking?.what === "label";
  // Whatever leaves the list is let go of. While someone puts on labels, one can come right back.
  if (selection.length < chosen.size && !isLabelling) {
    setChosen(new Set(selection.map(({ id }) => id)));
  }

  const isBoard = address.layout === "board";
  const far = new Set(isBoard ? groups.slice(NEAR).map(({ key }) => key) : []);
  const shown = useShown(JSON.stringify(address), isBoard ? 50 : 100, far);
  const { main, focused, move } = useFocused(groups, issuesIn, (group, index, above) => {
    if (isBoard) {
      shown.reveal(group.key, index);
    } else {
      shown.reveal(LIST, above + index);
    }
  });

  /** Afterwards only those of `issues` that were refused stay chosen. Some may need no edit. */
  const change = async (issues: Array<IssueSummary>, edits: Array<IssueEdit>) => {
    const refused = await edit(edits);
    const kept = new Set(refused.map(({ issue }) => issue.id));
    const done = new Set(issues.flatMap(({ id }) => (kept.has(id) ? [] : [id])));
    setChosen((known) => new Set([...known].filter((id) => !done.has(id))));
    return refused;
  };

  /**
   * Someone who left gets nothing more, an agent would start to work, which costs money, and which
   * day of several an issue should get is not clear.
   */
  const isClosed = ({ key }: ArrangedGroup) =>
    address.group === "agent" ||
    (address.group === "due" && dayIn(dueGroup.parse(key), looker.today) === undefined) ||
    (address.group === "assignee" &&
      key !== "none" &&
      !members.some(({ userId }) => userId === key));
  const place = (issue: IssueSummary, from: string, to: ArrangedGroup, index: number) => {
    const why =
      address.group === "customer" && from !== to.key ? whyGiven(issue, looker, names) : null;
    if (why) {
      toast.info(why);
      return;
    }
    const input = moveIssue(address, issue, from, to, index, looker.today);
    if (input) {
      void change([issue], [{ issue, input }]);
    }
  };
  const drag = useDrag({
    placesIn: address.order === "manual" ? issuesIn : null,
    canDrop: (issue, from, to) =>
      !running.has(issue.id) &&
      (from === to.key
        ? address.order === "manual"
        : !isClosed(to) &&
          // What is closed is due no more, whatever its day is.
          !(address.group === "due" && from === "closed") &&
          // Which of its labels it should lose is not clear.
          !(address.group === "label" && to.key === "none" && issue.labelIds.length > 1)),
    onDrop: place,
  });

  const toggle = ({ id }: IssueSummary) => {
    setChosen(
      new Set(chosen.has(id) ? [...chosen].filter((each) => each !== id) : [...chosen, id]),
    );
  };
  const assignToMe = (issues: Array<IssueSummary>) => {
    void change(
      issues,
      issues.flatMap((issue): Array<IssueEdit> => {
        const from = issue.assignee?.userId ?? null;
        const to = me.user.id;
        return from === to ? [] : [{ issue, input: { property: "assignee", from, to } }];
      }),
    );
  };
  const ask = (what: Changed, issues: Array<IssueSummary>) => {
    if (issues.length > 0) {
      setAsking({ what, issues });
    }
  };
  const items: Items = {
    address,
    looker,
    names,
    agents,
    ties,
    selected: chosen,
    running,
    drag,
    shown,
    toggle,
    ask,
    assignToMe,
    trash: setTrashing,
    place: (issue, group, index) => {
      place(issue, group.key, group, index);
    },
  };
  const [first] = trashing;
  const [trashed, leave, are, them] =
    first && trashing.length === 1
      ? [issueKey(workspace.issuePrefix, first.number), "It leaves", "is", "it"]
      : [`${trashing.length} issues`, "They leave", "are", "them"];
  const trash = useMutation({
    mutationFn: () =>
      change(
        trashing,
        trashing.map((issue) => ({ issue, input: "trash" })),
      ),
    onSuccess: (refused) => {
      if (refused.length === 0) {
        toast.success(`${trashed} ${are} in Trash.`);
      }
    },
  });

  const targets = () => {
    const issue = focused();
    return selection.length > 0 ? selection : issue ? [issue] : [];
  };
  const add = (key?: string) => {
    setAdding(key === undefined ? {} : { within: { group: address.group, key } });
  };
  const clear = () => {
    setChosen(new Set());
  };
  const isFiltered = hasFilter(address);
  const end = isFiltered
    ? null
    : frame?.end?.((dealId) => {
        setAdding({ dealId });
      });
  const create = address.fromSales ? "New follow-up" : "New issue";
  useKeys({
    c: () => {
      add();
    },
    j: () => {
      move(1);
    },
    k: () => {
      move(-1);
    },
    x: () => {
      const issue = focused();
      if (issue) {
        toggle(issue);
      }
    },
    ...changeKeys((what) => {
      ask(what, targets());
    }),
    i: () => {
      assignToMe(targets());
    },
    f: () => {
      setIsFilterOpen(true);
    },
    v: () => {
      changeAddress({ layout: isBoard ? "list" : "board" });
    },
    Escape: clear,
  });

  const Groups = isBoard ? IssueBoard : IssueList;
  return (
    <>
      <Screen
        isFilled
        title={titleOf(address, savedView)}
        trail={[{ label: "Issues", to: issuesPath(workspace.id) }]}
        {...(frame && { title: frame.title, trail: frame.trail })}
        actions={
          <Hint label={create} shortcut="C">
            <Button
              size="sm"
              aria-keyshortcuts="c"
              onClick={() => {
                add();
              }}
            >
              <Plus aria-hidden data-icon="inline-start" />
              {create}
            </Button>
          </Hint>
        }
        tools={
          <>
            {frame?.tabs}
            {isThere ? (
              <Toolbar
                address={address}
                onChange={changeAddress}
                isFilterOpen={isFilterOpen}
                onFilterOpen={setIsFilterOpen}
                members={members}
                agents={agents}
                labels={labels}
                projects={projects}
                deals={deals}
                companies={companies}
              >
                {isWithinScope(address) ? null : (
                  <ViewActions
                    list={list}
                    onSave={() => {
                      setSaving(list.keep());
                    }}
                  />
                )}
              </Toolbar>
            ) : null}
          </>
        }
      >
        <div className="flex h-full flex-col">
          <div className="min-h-0 flex-1" {...main}>
            <Loaded query={query}>
              {() =>
                !isThere ? (
                  <EmptyState
                    icon={Bookmark}
                    title="This view is unavailable"
                    body="Someone may have deleted it. Its issues are still in the other views."
                  >
                    <LinkButton icon={Zap} to={issuesPath(workspace.id)}>
                      Open Active
                    </LinkButton>
                  </EmptyState>
                ) : all.length > 0 || end ? (
                  <Groups groups={groups} items={items} isClosed={isClosed} onAdd={add} end={end} />
                ) : isFiltered ? (
                  <EmptyState
                    icon={ListFilter}
                    title="No issues match these filters"
                    body="Other issues in this list are hidden by them."
                  >
                    <Button
                      variant="outline"
                      onClick={() => {
                        changeAddress(withoutFilters(address));
                      }}
                    >
                      <X aria-hidden data-icon="inline-start" />
                      Clear filters
                    </Button>
                  </EmptyState>
                ) : address.fromSales ? (
                  <EmptyState
                    icon={CalendarClock}
                    title="No follow-ups"
                    body="A follow-up is an issue that belongs to a deal. Add one here or on the page of the deal."
                  />
                ) : (
                  <EmptyState
                    icon={CircleDot}
                    title="No issues here"
                    body={
                      address.view === "mine"
                        ? "Open issues assigned to you show up here."
                        : "An issue is one thing to get done. Everyone in this workspace sees it."
                    }
                  />
                )
              }
            </Loaded>
          </div>
          {selection.length > 0 ? (
            <SelectionBar issues={selection} items={items} onClear={clear} />
          ) : null}
        </div>
      </Screen>
      {/* Without the list it would take the project and the labels for gone, and not know the view. */}
      {adding && query.data ? (
        <NewIssueDialog
          start={{
            ...startIn(address, { me: me.user.id, today: looker.today }, adding.within),
            ...(adding.dealId && { dealId: adding.dealId }),
          }}
          isFollowUp={address.fromSales}
          labels={labels}
          projects={projects}
          pathOf={pathOf}
          onClose={() => {
            setAdding(null);
          }}
        />
      ) : null}
      {saving ? (
        <SaveViewDialog
          kept={saving}
          onClose={() => {
            setSaving(null);
          }}
        />
      ) : null}
      {asking ? (
        <ChangeDialog
          {...asking}
          current={asking.issues.map(
            (seen) => query.data?.issues.find(({ id }) => id === seen.id) ?? seen,
          )}
          members={members}
          labels={labels}
          projects={projects}
          places={looker}
          names={names}
          onClose={() => {
            setAsking(null);
          }}
          onEdit={(edits) => void (isLabelling ? edit(edits) : change(asking.issues, edits))}
        />
      ) : null}
      {first ? (
        <Confirm
          isOpen
          onOpenChange={() => {
            setTrashing([]);
          }}
          icon={Trash2}
          title={`Move ${trashed} to Trash?`}
          body={`${leave} every list right away. You can restore ${them} for ${TRASH_DAYS} days.`}
          action="Move to Trash"
          mutation={trash}
          onDone={() => {
            setTrashing([]);
          }}
        />
      ) : null}
    </>
  );
}

const lifetime = `Issues are deleted for good ${TRASH_DAYS} days after they were moved here.`;

function IssueTrash() {
  const { workspace } = useShell();
  return (
    <Screen title={viewName.trash} trail={[{ label: "Issues", to: issuesPath(workspace.id) }]}>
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
        <RestoreIssue number={number} isSmall />
      </TableCell>
    </TableRow>
  );
}
