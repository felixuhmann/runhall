import { NO_LABEL, NO_OWNER } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Tag, UserRound } from "lucide-react";
import type { FilterField } from "@/components/filters";
import { AssigneeIcon } from "@/components/issues/icons";
import { useShell } from "@/hooks/use-shell";
import { labelsQuery, peopleQuery } from "@/lib/queries";

export function useOwnerField(): FilterField<"owner"> {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  return {
    field: "owner",
    name: "Owner",
    icon: <UserRound aria-hidden />,
    choices: [
      { value: "me", name: "Me", icon: <UserRound aria-hidden /> },
      { value: "none", name: NO_OWNER, icon: <AssigneeIcon name={undefined} /> },
      ...(data?.members ?? []).map(({ userId, name }) => ({
        value: userId,
        name,
        icon: <AssigneeIcon name={name} />,
      })),
    ],
    gone: "Former teammate",
  };
}

export function useLabelField(): FilterField<"label"> {
  const { workspace } = useShell();
  const { data: labels = [] } = useQuery(labelsQuery(workspace.id));
  return {
    field: "label",
    name: "Label",
    icon: <Tag aria-hidden />,
    choices: [
      { value: "none", name: NO_LABEL },
      ...labels.map(({ id, name }) => ({ value: id, name })),
    ],
    gone: "Deleted label",
  };
}
