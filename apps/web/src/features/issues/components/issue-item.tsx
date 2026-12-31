import { NOBODY, customerOf, issueKey, priorityName, statusName } from "@company/shared";
import type { ArrangedGroup, IssueSummary, Looker, NamedAgent } from "@company/shared";
import { cn } from "cn";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Box,
  ChevronsDown,
  Handshake,
  Link2,
  MoreHorizontal,
  SquareArrowOutUpRight,
  Trash2,
  UserRoundCheck,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { changes } from "@/features/issues/components/change-dialog";
import type { Changed } from "@/features/issues/components/change-dialog";
import { copyLink } from "@/features/issues/components/copy-link";
import { IssueMarks } from "@/features/issues/components/marks";
import { issuePath } from "@/features/issues/model/issues";
import type { IssueAddress } from "@/features/issues/model/issues";
import type { Ties } from "@/features/issues/model/relations";
import { DueDay } from "@/features/issues/parts/due-day";
import { AssigneeIcon, PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { LabelChips, LabelCount } from "@/features/labels/parts/labels";
import { AgentFace } from "@/features/people/parts/names";
import type { Dragging } from "@/hooks/use-drag";
import { useShell } from "@/hooks/use-shell";
import type { Shown } from "@/hooks/use-shown";

export interface Items {
  address: IssueAddress;
  looker: Looker;
  names: ReadonlyMap<string, string>;
  agents: ReadonlyMap<string, NamedAgent>;
  ties: (issue: IssueSummary) => Ties;
  selected: ReadonlySet<string>;
  /** On their way to the server. */
  running: ReadonlySet<string>;
  drag: Dragging<IssueSummary, ArrangedGroup>;
  shown: Shown;
  toggle: (issue: IssueSummary) => void;
  ask: (what: Changed, issues: Array<IssueSummary>) => void;
  assignToMe: (issues: Array<IssueSummary>) => void;
  trash: (issues: Array<IssueSummary>) => void;
  /** To a place among the other issues of its group. */
  place: (issue: IssueSummary, group: ArrangedGroup, index: number) => void;
}

interface ItemProps {
  issue: IssueSummary;
  index: number;
  group: ArrangedGroup;
  items: Items;
}

function useItem({ issue, group: { key: from }, items }: ItemProps) {
  const { workspace } = useShell();
  const { address, looker, names, agents, selected, running, drag } = items;
  const { id, number, title, assignee, agentId, labelIds, assignment, dealId } = issue;
  const deal = dealId ? names.get(dealId) : undefined;
  const customer = names.get(customerOf(issue, looker) ?? "");
  const mark = drag.over?.group === from && drag.over.mark?.id === id ? drag.over.mark : null;
  return {
    key: issueKey(workspace.issuePrefix, number),
    // The name on the issue can be an old one.
    assignee: assignee ? names.get(assignee.userId) : undefined,
    agent: agentId ? agents.get(agentId) : undefined,
    // Within a project everything here is in it.
    project: assignment && !address.fromProject ? names.get(assignment.projectId) : undefined,
    // On the page of a company nobody has to read who the customer is.
    deal: deal && [address.fromCompany ? undefined : customer, deal].filter(Boolean).join(" · "),
    labelNames: labelIds
      .flatMap((label) => names.get(label) ?? [])
      .toSorted((one, other) => one.localeCompare(other)),
    row: {
      "data-row": id,
      "aria-busy": running.has(id),
      ...drag.item(issue, from, location.origin + issuePath(workspace.id, number)),
    },
    look: cn(
      "group/issue relative",
      (running.has(id) || drag.dragged === id) && "opacity-50",
      mark && "before:absolute before:inset-x-0 before:z-10 before:h-0.5 before:bg-ring",
      mark?.side === "above" && "before:-top-px",
      mark?.side === "below" && "before:-bottom-px",
    ),
    link: {
      to: issuePath(workspace.id, number, address),
      "data-issue": id,
      draggable: false,
      title,
    },
    isSelected: selected.has(id),
  };
}

/** Shown to whoever points at the issue, stands on it with the keyboard or has no mouse. */
const Quiet = ({ isKept = false, children }: { isKept?: boolean; children: ReactNode }) => (
  <span
    className={cn(
      "flex shrink-0 has-data-popup-open:opacity-100",
      !isKept &&
        "opacity-0 group-focus-within/issue:opacity-100 group-hover/issue:opacity-100 pointer-coarse:opacity-100",
    )}
  >
    {children}
  </span>
);

const Select = ({
  issue,
  name,
  isSelected,
  items,
}: Pick<ItemProps, "issue" | "items"> & { name: string; isSelected: boolean }) => (
  <Quiet isKept={isSelected}>
    <Checkbox
      aria-label={`Select ${name}`}
      checked={isSelected}
      onCheckedChange={() => {
        items.toggle(issue);
      }}
    />
  </Quiet>
);

function Menu({ issue, index, group, items, name }: ItemProps & { name: string }) {
  const { me, workspace } = useShell();
  const navigate = useNavigate();
  const { address, ask, place } = items;
  const last = group.issues.length - 1;
  return (
    <Quiet>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`} />}
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          {changes.map(({ what, words, shortcut, icon: Icon }) => (
            <DropdownMenuItem
              key={what}
              onClick={() => {
                ask(what, [issue]);
              }}
            >
              <Icon />
              {words}…<DropdownMenuShortcut aria-hidden>{shortcut}</DropdownMenuShortcut>
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem
            disabled={issue.assignee?.userId === me.user.id}
            onClick={() => {
              items.assignToMe([issue]);
            }}
          >
            <UserRoundCheck />
            Assign to me
            <DropdownMenuShortcut aria-hidden>I</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {address.order === "manual" ? (
            <>
              {(
                [
                  ["Move to top", ArrowUpToLine, 0],
                  ["Move up", ArrowUp, index - 1],
                  ["Move down", ArrowDown, index + 1],
                  ["Move to bottom", ArrowDownToLine, last],
                ] as const
              ).map(([words, Icon, to]) => (
                <DropdownMenuItem
                  key={words}
                  disabled={to < 0 || to > last || to === index}
                  onClick={() => {
                    place(issue, group, to);
                  }}
                >
                  <Icon />
                  {words}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem
            onClick={() => void navigate(issuePath(workspace.id, issue.number, address))}
          >
            <SquareArrowOutUpRight />
            Open
            <DropdownMenuShortcut aria-hidden>↵</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => void copyLink(workspace.id, issue.number)}>
            <Link2 />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              items.trash([issue]);
            }}
          >
            <Trash2 />
            Move to Trash
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </Quiet>
  );
}

const Priority = ({ priority }: Pick<IssueSummary, "priority">) => (
  <>
    <span title={priorityName[priority]}>
      <PriorityIcon priority={priority} />
    </span>
    <span className="sr-only">{priorityName[priority]}</span>
  </>
);
const Status = ({ status }: Pick<IssueSummary, "status">) => (
  <>
    <StatusIcon status={status} />
    <span className="sr-only">{statusName[status]}</span>
  </>
);
const Assignee = ({ name = NOBODY }: { name: string | undefined }) => (
  <>
    <span title={name}>
      <AssigneeIcon name={name === NOBODY ? undefined : name} />
    </span>
    <span className="sr-only">{name}</span>
  </>
);
const Project = ({ name }: { name: string }) => (
  <Badge variant="outline" className="max-w-40 min-w-0 shrink" title={name}>
    <Box aria-hidden />
    <span className="sr-only">Project </span>
    <span className="truncate">{name}</span>
  </Badge>
);
const Agent = ({ agent: { face, name } }: { agent: NamedAgent }) => (
  <>
    <span title={name}>
      <AgentFace face={face} />
    </span>
    <span className="sr-only">Agent {name}</span>
  </>
);
const Deal = ({ name }: { name: string }) => (
  <Badge variant="outline" className="max-w-64 min-w-0 shrink" title={name}>
    <Handshake aria-hidden />
    <span className="sr-only">Deal </span>
    <span className="truncate">{name}</span>
  </Badge>
);

/** The title comes first. The narrower the list, the less stands beside it. */
export function Row(props: ItemProps) {
  const { issue, items } = props;
  const { key, assignee, agent, project, deal, labelNames, row, look, link, isSelected } =
    useItem(props);
  const { address, looker } = items;
  const due = <DueDay issue={issue} today={looker.today} />;
  return (
    <li
      {...row}
      className={cn(
        look,
        address.fromSales && "@max-2xl/list:h-14",
        "flex h-11 items-center gap-3 pr-2 pl-4 text-sm ring-inset hover:bg-muted/40 has-[[data-issue]:focus-visible]:ring-3 has-[[data-issue]:focus-visible]:ring-ring/50 @max-2xl/list:gap-2",
        isSelected && "bg-muted/60",
      )}
    >
      <Select issue={issue} name={key} isSelected={isSelected} items={items} />
      <Link
        {...link}
        className="flex h-full min-w-0 flex-1 items-center gap-3 outline-none @max-2xl/list:gap-2"
      >
        <Priority priority={issue.priority} />
        <span
          className={cn(
            "min-w-16 shrink-0 text-muted-foreground tabular-nums @max-2xl/list:min-w-0",
            address.fromSales && "@max-2xl/list:hidden",
          )}
        >
          {key}
        </span>
        <Status status={issue.status} />
        <span className="grid min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{issue.title}</span>
            <IssueMarks ties={items.ties(issue)} />
          </span>
          {address.fromSales ? (
            <span className="flex min-w-0 gap-2 text-xs text-muted-foreground @2xl/list:hidden">
              <span className="min-w-0 flex-1 truncate">{deal ? `${key} · ${deal}` : key}</span>
              {due}
            </span>
          ) : null}
        </span>
        {deal ? (
          <span
            className={cn(
              "flex min-w-0 shrink-0 @max-2xl/list:hidden",
              !address.fromSales && "@max-4xl/list:hidden",
            )}
          >
            <Deal name={deal} />
          </span>
        ) : null}
        {project ? (
          <span className="flex min-w-0 shrink-0 @max-4xl/list:hidden">
            <Project name={project} />
          </span>
        ) : null}
        {labelNames.length > 0 ? (
          <>
            <span className="flex min-w-0 shrink-0 gap-1 @max-4xl/list:hidden">
              <LabelChips names={labelNames} most={2} />
            </span>
            <span className="flex @max-2xl/list:hidden @4xl/list:hidden">
              <LabelCount names={labelNames} />
            </span>
          </>
        ) : null}
        {issue.dueOn ? <span className="@max-2xl/list:hidden">{due}</span> : null}
        {agent ? <Agent agent={agent} /> : null}
        <Assignee name={assignee} />
      </Link>
      <Menu {...props} name={key} />
    </li>
  );
}

export function IssueCard(props: ItemProps) {
  const { issue, items } = props;
  const { key, assignee, agent, project, deal, labelNames, row, look, link, isSelected } =
    useItem(props);
  return (
    <li
      {...row}
      className={cn(
        look,
        "rounded-xl has-[[data-issue]:focus-visible]:ring-3 has-[[data-issue]:focus-visible]:ring-ring/50",
        isSelected && "ring-2 ring-primary",
      )}
    >
      <Card size="sm">
        <CardContent>
          <div className="absolute top-3 right-11 z-10 flex h-7 items-center gap-1">
            <Select issue={issue} name={key} isSelected={isSelected} items={items} />
            <Menu {...props} name={key} />
          </div>
          {/* The whole card opens the issue. */}
          <Link {...link} className="grid gap-2 outline-none after:absolute after:inset-0">
            <span className="flex h-7 items-center gap-2">
              <span className="text-muted-foreground tabular-nums">{key}</span>
              <span className={cn("flex", items.address.group === "status" && "sr-only")}>
                <Status status={issue.status} />
              </span>
              <span className="ml-auto flex items-center gap-2">
                {agent ? <Agent agent={agent} /> : null}
                <Assignee name={assignee} />
              </span>
            </span>
            <span className="line-clamp-2 wrap-anywhere">{issue.title}</span>
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <Priority priority={issue.priority} />
              <IssueMarks ties={items.ties(issue)} />
              {project ? <Project name={project} /> : null}
              <LabelChips names={labelNames} most={2} />
              {deal ? <Deal name={deal} /> : null}
              <DueDay issue={issue} today={items.looker.today} />
            </span>
          </Link>
        </CardContent>
      </Card>
    </li>
  );
}

/**
 * Draws more when it comes near, or when someone who cannot scroll presses it. `within` is what
 * scrolls it there.
 */
export function ShowMore({
  within = "[data-scroller]",
  onMore,
}: {
  within?: string;
  onMore: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const more = useEffectEvent(onMore);
  useEffect(() => {
    const { current } = button;
    if (!current) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          more();
        }
      },
      { root: current.closest(within), rootMargin: "800px" },
    );
    observer.observe(current);
    return () => {
      observer.disconnect();
    };
  }, [within]);
  return (
    <div className="flex justify-center p-2">
      <Button ref={button} variant="ghost" size="sm" onClick={onMore}>
        <ChevronsDown aria-hidden data-icon="inline-start" />
        Show more
      </Button>
    </div>
  );
}
