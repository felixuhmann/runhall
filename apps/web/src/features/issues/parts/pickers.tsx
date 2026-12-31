import { issuePriority, issueStatus, priorityName, statusName } from "@company/shared";
import type { IssuePriority, IssueStatus } from "@company/shared";
import type { PickerProps } from "@/components/common/picker";
import { Picker, DayPicker } from "@/components/common/picker";
import { PriorityIcon, StatusIcon } from "./icons.tsx";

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

export const DuePicker = (props: PickerProps<string | null>) => (
  <DayPicker {...props} label="Due" />
);
