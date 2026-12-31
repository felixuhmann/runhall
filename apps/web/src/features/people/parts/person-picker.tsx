import { NOBODY, NO_OWNER } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { Option, PickerProps } from "@/components/common/picker";
import { Picker } from "@/components/common/picker";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";
import { AssigneeIcon } from "./assignee-icon.tsx";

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

type PersonProps = PickerProps<string | null> & { former?: Someone | null };

/** One of the members, or nobody. */
export function PersonPicker({
  label,
  nobody,
  former,
  ...props
}: PersonProps & { label: string; nobody: string }) {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  return (
    <Picker
      label={label}
      options={assigneeOptions(data?.members ?? [], { former, nobody })}
      {...props}
    />
  );
}

export const AssigneePicker = (props: PersonProps) => (
  <PersonPicker label="Assignee" nobody={NOBODY} {...props} />
);

export const OwnerPicker = (props: PersonProps) => (
  <PersonPicker label="Owner" nobody={NO_OWNER} {...props} />
);
