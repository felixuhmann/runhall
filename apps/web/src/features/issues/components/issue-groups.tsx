import {
  NOBODY,
  NO_AGENT,
  NO_CUSTOMER,
  NO_LABEL,
  NO_PROJECT,
  dueGroup,
  dueGroupName,
  issuePriority,
  issueStatus,
  priorityName,
  statusName,
} from "@company/shared";
import type { ArrangedGroup } from "@company/shared";
import { cn } from "cn";
import { Bot, Box, Building2, Calendar, Plus, Tag } from "lucide-react";
import type { ReactNode } from "react";
import { Board, BoardColumn } from "@/components/common/board";
import { ShowMore } from "@/components/common/show-more";
import { Button } from "@/components/ui/button";
import type { Items } from "@/features/issues/components/issue-item";
import { PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { AgentFace } from "@/features/people/parts/names";
import { IssueCard, Row } from "./issue-item.tsx";

interface Props {
  groups: Array<ArrangedGroup>;
  items: Items;
  /** Whether nobody can add an issue to the group or move one there. */
  isClosed: (group: ArrangedGroup) => boolean;
  onAdd: (group: string) => void;
  /** Stands behind the last group. */
  end?: ReactNode;
}

function describe(
  { address, agents }: Items,
  { key, name }: ArrangedGroup,
): { name: string; icon: ReactNode; look?: string } {
  switch (address.group) {
    case "status": {
      const status = issueStatus.parse(key);
      return { name: statusName[status], icon: <StatusIcon status={status} /> };
    }
    case "priority": {
      const priority = issuePriority.parse(key);
      return { name: priorityName[priority], icon: <PriorityIcon priority={priority} /> };
    }
    case "assignee":
      return { name: name ?? NOBODY, icon: <AssigneeIcon name={name ?? undefined} /> };
    case "agent": {
      const agent = agents.get(key);
      return {
        name: name ?? NO_AGENT,
        icon: agent ? (
          <AgentFace face={agent.face} />
        ) : (
          <Bot aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        ),
      };
    }
    case "label":
      return {
        name: name ?? NO_LABEL,
        icon: <Tag aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
      };
    case "project":
      return {
        name: name ?? NO_PROJECT,
        icon: <Box aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
      };
    case "customer":
      return {
        name: name ?? NO_CUSTOMER,
        icon: <Building2 aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
      };
    case "due": {
      const when = dueGroup.parse(key);
      return {
        name: dueGroupName[when],
        icon: (
          <Calendar
            aria-hidden
            className={cn(
              "size-4 shrink-0",
              when === "overdue" ? "text-destructive" : "text-muted-foreground",
            )}
          />
        ),
        look: when === "overdue" ? "text-destructive" : "",
      };
    }
  }
}

function useGroup(group: ArrangedGroup, { items, isClosed, onAdd }: Omit<Props, "groups" | "end">) {
  const { name, icon, look } = describe(items, group);
  return {
    section: { "aria-label": name, "data-group": group.key, ...items.drag.group(group) },
    isOver: items.drag.over?.group === group.key,
    header: (
      <>
        {icon}
        <h2 className={cn("min-w-0 truncate font-medium", look)}>{name}</h2>
        <span className="text-muted-foreground tabular-nums">{group.issues.length}</span>
        {isClosed(group) ? null : (
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label={`New issue in ${name}`}
            title={`New issue in ${name}`}
            onClick={() => {
              onAdd(group.key);
            }}
          >
            <Plus aria-hidden />
          </Button>
        )}
      </>
    ),
  };
}

export const LIST = "list";

export function IssueList({ groups, end, ...rest }: Props) {
  const { shown } = rest.items;
  const parts: Array<{ group: ArrangedGroup; room: number }> = [];
  let room = shown.countIn(LIST);
  for (const group of groups) {
    parts.push({ group, room });
    room -= group.issues.length;
  }
  return (
    <div data-scroller className="@container/list h-full overflow-y-auto">
      {parts.map((part) =>
        part.room > 0 ? <ListGroup key={part.group.key} {...part} {...rest} /> : null,
      )}
      {room < 0 ? (
        <ShowMore
          key={shown.countIn(LIST)}
          onMore={() => {
            shown.more(LIST);
          }}
        />
      ) : (
        end
      )}
    </div>
  );
}

function ListGroup({
  group,
  room,
  ...rest
}: Omit<Props, "groups" | "end"> & { group: ArrangedGroup; room: number }) {
  const { section, isOver, header } = useGroup(group, rest);
  return (
    <section {...section} className={cn(isOver && "bg-muted/40")}>
      <div className="flex h-10 items-center gap-3 bg-muted/60 pr-2 pl-4 text-sm">{header}</div>
      <ul className="divide-y">
        {group.issues.slice(0, room).map((issue, index) => (
          <Row key={issue.id} issue={issue} index={index} group={group} items={rest.items} />
        ))}
      </ul>
    </section>
  );
}

export const IssueBoard = ({ groups, end, ...rest }: Props) => (
  <Board>
    {groups.map((group) => (
      <Column key={group.key} group={group} {...rest} />
    ))}
    {end}
  </Board>
);

function Column({ group, ...rest }: Omit<Props, "groups" | "end"> & { group: ArrangedGroup }) {
  const { section, isOver, header } = useGroup(group, rest);
  const { shown } = rest.items;
  const count = shown.countIn(group.key);
  return (
    <BoardColumn
      {...section}
      isOver={isOver}
      header={
        <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-3 text-sm">{header}</div>
      }
    >
      <ul className="grid gap-2">
        {group.issues.slice(0, count).map((issue, index) => (
          <IssueCard key={issue.id} issue={issue} index={index} group={group} items={rest.items} />
        ))}
      </ul>
      {group.issues.length > count ? (
        <ShowMore
          key={count}
          within={count === 0 ? "[data-board]" : "[data-scroller]"}
          onMore={() => {
            shown.more(group.key);
          }}
        />
      ) : null}
    </BoardColumn>
  );
}
