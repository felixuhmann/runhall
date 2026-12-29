import {
  NOBODY,
  NO_AGENT,
  NO_CUSTOMER,
  NO_LABEL,
  NO_PROJECT,
  issuePriority,
  issueStatus,
  priorityName,
  statusName,
} from "@company/shared";
import type { ArrangedGroup } from "@company/shared";
import { cn } from "cn";
import { Bot, Box, Building2, Plus, Tag } from "lucide-react";
import { AssigneeIcon, PriorityIcon, StatusIcon } from "@/components/issues/icons";
import { IssueCard, Row, ShowMore } from "@/components/issues/issue-item";
import type { Items } from "@/components/issues/issue-item";
import { AgentFace } from "@/components/names";
import { Button } from "@/components/ui/button";

interface Props {
  groups: Array<ArrangedGroup>;
  items: Items;
  /** Whether nobody can add an issue to the group or move one there. */
  isClosed: (group: ArrangedGroup) => boolean;
  onAdd: (group: string) => void;
}

function describe({ address, agents }: Items, { key, name }: ArrangedGroup) {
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
  }
}

function useGroup(group: ArrangedGroup, { items, isClosed, onAdd }: Omit<Props, "groups">) {
  const { name, icon } = describe(items, group);
  return {
    section: { "aria-label": name, "data-group": group.key, ...items.drag.group(group) },
    isOver: items.drag.over?.group === group.key,
    header: (
      <>
        {icon}
        <h2 className="min-w-0 truncate font-medium">{name}</h2>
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

export function IssueList({ groups, ...rest }: Props) {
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
      ) : null}
    </div>
  );
}

function ListGroup({
  group,
  room,
  ...rest
}: Omit<Props, "groups"> & { group: ArrangedGroup; room: number }) {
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

export const IssueBoard = ({ groups, ...rest }: Props) => (
  <div
    data-board
    className="flex h-full gap-3 overflow-x-auto px-4 pb-4 max-sm:snap-x max-sm:snap-mandatory"
  >
    {groups.map((group) => (
      <Column key={group.key} group={group} {...rest} />
    ))}
  </div>
);

function Column({ group, ...rest }: Omit<Props, "groups"> & { group: ArrangedGroup }) {
  const { section, isOver, header } = useGroup(group, rest);
  const { shown } = rest.items;
  const count = shown.countIn(group.key);
  return (
    <section
      {...section}
      className={cn(
        "flex h-full w-5/6 shrink-0 snap-center flex-col rounded-xl bg-muted/50 sm:w-80",
        isOver && "bg-muted ring-2 ring-ring/50 ring-inset",
      )}
    >
      <div className="flex h-11 shrink-0 items-center gap-2 pr-2 pl-3 text-sm">{header}</div>
      <div data-scroller className="min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-2">
        <ul className="grid gap-2">
          {group.issues.slice(0, count).map((issue, index) => (
            <IssueCard
              key={issue.id}
              issue={issue}
              index={index}
              group={group}
              items={rest.items}
            />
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
      </div>
    </section>
  );
}
