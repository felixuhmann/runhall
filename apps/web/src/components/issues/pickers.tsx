import { issuePriority, issueStatus } from "@company/shared";
import type { IssuePriority, IssueStatus } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Calendar, CalendarCheck, X } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { FormField } from "@/components/form-field";
import { AssigneeIcon, PriorityIcon, StatusIcon } from "@/components/issues/icons";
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
import { NOBODY, formatDay, priorityName, statusName } from "@/lib/issues";
import { peopleQuery } from "@/lib/queries";
import { useShell } from "@/hooks/use-shell";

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

function Menu<Value extends string | null>({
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
  <Menu label="Status" options={statusOptions} {...props} />
);

export const PriorityPicker = (props: PickerProps<IssuePriority>) => (
  <Menu label="Priority" options={priorityOptions} {...props} />
);

export const assigneeOptions = (
  people: Array<{ userId: string; name: string }>,
): Array<Option<string | null>> => [
  { value: null, label: NOBODY, icon: <AssigneeIcon name={undefined} /> },
  ...people.map(({ userId, name }) => ({
    value: userId,
    label: name,
    icon: <AssigneeIcon name={name} />,
  })),
];

/** `former` is someone who left and still stands on a closed issue. */
export function AssigneePicker({
  former,
  ...props
}: PickerProps<string | null> & { former?: { userId: string; name: string } | null }) {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  const members = data?.members ?? [];
  const people =
    former && !members.some(({ userId }) => userId === former.userId)
      ? [...members, former]
      : members;
  return <Menu label="Assignee" options={assigneeOptions(people)} {...props} />;
}

export function DuePicker({
  value,
  onChange,
  isPlain = false,
  onOpen,
}: PickerProps<string | null>) {
  const [isOpen, setIsOpen] = useState(false);
  const [seen, setSeen] = useState(value);
  const [day, setDay] = useState("");
  const name = value ? formatDay(value, true) : "No due day";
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
      <PopoverTrigger render={<Button {...pickerTrigger("Due", name, isPlain)} />}>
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
          <FormField label="Due day">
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
