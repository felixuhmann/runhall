import { NOBODY, priorityName, statusName } from "@company/shared";
import type { IssueSummary, NamedAgent } from "@company/shared";
import { cn } from "cn";
import { Box, Handshake } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import type { ItemProps } from "@/features/issues/hooks/use-item";
import { PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { AgentFace } from "@/features/people/parts/names";

/** Shown to whoever points at the issue, stands on it with the keyboard or has no mouse. */
export const Quiet = ({ isKept = false, children }: { isKept?: boolean; children: ReactNode }) => (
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

export const Select = ({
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

export const Priority = ({ priority }: Pick<IssueSummary, "priority">) => (
  <>
    <span title={priorityName[priority]}>
      <PriorityIcon priority={priority} />
    </span>
    <span className="sr-only">{priorityName[priority]}</span>
  </>
);
export const Status = ({ status }: Pick<IssueSummary, "status">) => (
  <>
    <StatusIcon status={status} />
    <span className="sr-only">{statusName[status]}</span>
  </>
);
export const Assignee = ({ name = NOBODY }: { name: string | undefined }) => (
  <>
    <span title={name}>
      <AssigneeIcon name={name === NOBODY ? undefined : name} />
    </span>
    <span className="sr-only">{name}</span>
  </>
);
export const Project = ({ name }: { name: string }) => (
  <Badge variant="outline" className="max-w-40 min-w-0 shrink" title={name}>
    <Box aria-hidden />
    <span className="sr-only">Project </span>
    <span className="truncate">{name}</span>
  </Badge>
);
export const Agent = ({ agent: { face, name } }: { agent: NamedAgent }) => (
  <>
    <span title={name}>
      <AgentFace face={face} />
    </span>
    <span className="sr-only">Agent {name}</span>
  </>
);
export const Deal = ({ name }: { name: string }) => (
  <Badge variant="outline" className="max-w-64 min-w-0 shrink" title={name}>
    <Handshake aria-hidden />
    <span className="sr-only">Deal </span>
    <span className="truncate">{name}</span>
  </Badge>
);
