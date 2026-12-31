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
import { GroupHeader } from "@/components/common/group-header";
import { IconButton } from "@/components/common/icon-button";
import { ShowMore } from "@/components/common/show-more";
import { IssueCard } from "@/features/issues/components/issue-card";
import { IssueRow } from "@/features/issues/components/issue-row";
import { LIST } from "@/features/issues/hooks/use-issue-rows";
import type { Items } from "@/features/issues/hooks/use-item";
import { PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { AgentFace } from "@/features/people/parts/names";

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

function useGroup(
  group: ArrangedGroup,
  isBoard: boolean,
  { items, isClosed, onAdd }: Omit<Props, "groups" | "end">,
) {
  const shown = describe(items, group);
  const { name } = shown;
  return {
    section: { "aria-label": name, "data-group": group.key, ...items.drag.group(group) },
    isOver: items.drag.over?.group === group.key,
    header: (
      <GroupHeader isBoard={isBoard} {...shown} count={group.issues.length}>
        {isClosed(group) ? null : (
          <IconButton
            className="ml-auto"
            label={`New issue in ${name}`}
            onClick={() => {
              onAdd(group.key);
            }}
          >
            <Plus aria-hidden />
          </IconButton>
        )}
      </GroupHeader>
    ),
  };
}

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
  const { section, isOver, header } = useGroup(group, false, rest);
  return (
    <section {...section} className={cn(isOver && "bg-muted/40")}>
      {header}
      <ul className="divide-y">
        {group.issues.slice(0, room).map((issue, index) => (
          <IssueRow key={issue.id} issue={issue} index={index} group={group} items={rest.items} />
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
  const { section, isOver, header } = useGroup(group, true, rest);
  const { shown } = rest.items;
  const count = shown.countIn(group.key);
  return (
    <BoardColumn {...section} isOver={isOver} header={header}>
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
