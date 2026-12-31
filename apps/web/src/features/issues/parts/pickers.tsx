import {
  NOBODY,
  NO_MILESTONE,
  NO_PROJECT,
  issuePriority,
  issueStatus,
  priorityName,
  statusName,
} from "@company/shared";
import type { Assignment, IssuePriority, IssueStatus, ProjectChoice } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Box, Calendar, CalendarCheck, Milestone, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { FormField } from "@/components/common/form-field";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { assignmentTo, formatDay } from "@/features/issues/model/issues";
import { AssigneeIcon, PriorityIcon, StatusIcon } from "@/features/issues/parts/icons";
import { useShell } from "@/hooks/use-shell";
import { peopleQuery } from "@/lib/queries";

export interface PickerProps<Value> {
  value: Value;
  /** `from` is what the person saw when they opened the menu, also when it changed since. */
  onChange: (to: Value, from: Value) => void;
  /** Without a border it stands among the properties of an issue. */
  isPlain?: boolean;
  onOpen?: () => void;
}

export interface Option<Value> {
  value: Value;
  label: string;
  icon: ReactNode;
}

export const pickerTrigger = (label: string, name: string, isPlain: boolean) =>
  ({
    type: "button",
    variant: isPlain ? "ghost" : "outline",
    size: "sm",
    "aria-label": `${label}: ${name}`,
    className: "h-auto min-h-7 max-w-full min-w-0 shrink",
  }) as const;

export function Picker<Value extends string | null>({
  label,
  options,
  value,
  onChange,
  isPlain = false,
  onOpen,
}: PickerProps<Value> & { label: string; options: Array<Option<Value>> }) {
  const [seen, setSeen] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  return (
    <DropdownMenu
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) {
          setSeen(value);
          onOpen?.();
        }
      }}
    >
      <DropdownMenuTrigger
        render={<Button {...pickerTrigger(label, current?.label ?? "", isPlain)} />}
      >
        {current?.icon}
        <span className="truncate">{current?.label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <DropdownMenuRadioGroup
          value={seen}
          onValueChange={(next: Value) => {
            if (next !== seen) {
              onChange(next, seen);
            }
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value} closeOnClick>
              {option.icon}
              <span className="truncate">{option.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const statusOptions = issueStatus.options.map((status) => ({
  value: status,
  label: statusName[status],
  icon: <StatusIcon status={status} />,
}));
export const priorityOptions = issuePriority.options.map((priority) => ({
  value: priority,
  label: priorityName[priority],
  icon: <PriorityIcon priority={priority} />,
}));

export const StatusPicker = (props: PickerProps<IssueStatus>) => (
  <Picker label="Status" options={statusOptions} {...props} />
);

export const PriorityPicker = (props: PickerProps<IssuePriority>) => (
  <Picker label="Priority" options={priorityOptions} {...props} />
);

interface Someone {
  userId: string;
  name: string;
}
/** `former` is someone who left and still stands on what is closed. */
export const assigneeOptions = (
  members: Array<Someone>,
  { former, nobody = NOBODY }: { former?: Someone | null | undefined; nobody?: string } = {},
): Array<Option<string | null>> => [
  { value: null, label: nobody, icon: <AssigneeIcon name={undefined} /> },
  ...(former && !members.some(({ userId }) => userId === former.userId)
    ? [...members, former]
    : members
  ).map(({ userId, name }) => ({
    value: userId,
    label: name,
    icon: <AssigneeIcon name={name} />,
  })),
];

export function AssigneePicker({
  former,
  ...props
}: PickerProps<string | null> & { former?: Someone | null }) {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  return (
    <Picker
      label="Assignee"
      options={assigneeOptions(data?.members ?? [], { former })}
      {...props}
    />
  );
}

export const projectOptions = (projects: Array<ProjectChoice>): Array<Option<string | null>> => [
  { value: null, label: NO_PROJECT, icon: <Box aria-hidden /> },
  ...projects.map(({ id, name }) => ({ value: id, label: name, icon: <Box aria-hidden /> })),
];

interface PlaceProps extends PickerProps<Assignment> {
  projects: Array<ProjectChoice>;
}

/** Both know the whole place as it was when the menu opened, because it changes as one. */
function usePlace({ value, onChange, onOpen, isPlain = false }: PlaceProps) {
  const [seen, setSeen] = useState(value);
  return {
    seen,
    choose: (next: Assignment) => {
      onChange(next, seen);
    },
    menu: {
      isPlain,
      onOpen: () => {
        setSeen(value);
        onOpen?.();
      },
    },
  };
}

export function ProjectPicker(props: PlaceProps) {
  const { choose, menu } = usePlace(props);
  return (
    <Picker
      {...menu}
      label="Project"
      options={projectOptions(props.projects)}
      value={props.value?.projectId ?? null}
      onChange={(id) => {
        choose(assignmentTo(id));
      }}
    />
  );
}

export function MilestonePicker(props: PlaceProps) {
  const { value, projects } = props;
  const { seen, choose, menu } = usePlace(props);
  const milestones = projects.find(({ id }) => id === value?.projectId)?.milestones ?? [];
  return (
    <Picker
      {...menu}
      label="Milestone"
      options={[
        { value: null, label: NO_MILESTONE, icon: <Milestone aria-hidden /> },
        ...milestones.map(({ id, name }) => ({
          value: id,
          label: name,
          icon: <Milestone aria-hidden />,
        })),
      ]}
      value={value?.milestoneId ?? null}
      onChange={(milestoneId) => {
        choose(seen && { ...seen, milestoneId });
      }}
    />
  );
}

export const DuePicker = (props: PickerProps<string | null>) => (
  <DayPicker {...props} label="Due" />
);

/** `label` is what the day is, such as Due. `question` asks for it, and `none` stands for no day. */
export function DayPicker({
  label,
  question = `${label} day`,
  none = `No ${label.toLowerCase()} day`,
  value,
  onChange,
  isPlain = false,
  onOpen,
}: PickerProps<string | null> & { label: string; question?: string; none?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  const [day, setDay] = useState("");
  const name = value ? formatDay(value, true) : none;
  const choose = (next: string | null) => {
    setIsOpen(false);
    if (next !== seen) {
      onChange(next, seen);
    }
  };
  return (
    <Popover
      open={isOpen}
      onOpenChange={(next) => {
        setIsOpen(next);
        if (next) {
          setSeen(value);
          setDay(value ?? "");
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger render={<Button {...pickerTrigger(label, name, isPlain)} />}>
        <Calendar aria-hidden />
        <span className="truncate">{name}</span>
      </PopoverTrigger>
      <PopoverContent align="start">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            // The form around it, whose dialog this stands in, is not sent.
            event.stopPropagation();
            choose(day || null);
          }}
        >
          <FormField label={question}>
            {(control) => (
              <Input
                {...control}
                type="date"
                value={day}
                min="0001-01-01"
                max="9999-12-31"
                onChange={({ target }) => {
                  setDay(target.value);
                }}
              />
            )}
          </FormField>
          <div className="flex justify-end gap-2">
            {seen ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  choose(null);
                }}
              >
                <X aria-hidden data-icon="inline-start" />
                Clear
              </Button>
            ) : null}
            <Button type="submit" size="sm" disabled={!day}>
              <CalendarCheck aria-hidden data-icon="inline-start" />
              Set day
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
