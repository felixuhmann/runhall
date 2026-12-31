import { NO_LABEL, NO_OWNER } from "@company/shared";
import type { DealSummary } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Building2, Tag, UserRound } from "lucide-react";
import type { FilterField } from "@/components/common/filters";
import { labelsQuery } from "@/features/labels/api/queries";
import { AssigneeIcon } from "@/features/people/parts/assignee-icon";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";

const noDeals: Array<DealSummary> = [];
/** Members, and whoever has left and still owns one of these deals because it is won or lost. */
export function useOwnerField(deals = noDeals): FilterField<"owner"> {
  const { workspace } = useShell();
  const { data } = useQuery(peopleQuery(workspace.id));
  const people = new Map(
    [...(data?.members ?? []), ...deals.flatMap(({ owner }) => owner ?? [])].map(
      ({ userId, name }) => [userId, name],
    ),
  );
  return {
    field: "owner",
    name: "Owner",
    icon: <UserRound aria-hidden />,
    choices: [
      { value: "me", name: "Me", icon: <UserRound aria-hidden /> },
      { value: "none", name: NO_OWNER, icon: <AssigneeIcon name={undefined} /> },
      ...[...people].map(([userId, name]) => ({
        value: userId,
        name,
        icon: <AssigneeIcon name={name} />,
      })),
    ],
    gone: "Former teammate",
  };
}

/** The companies that have one of these deals, by name. */
export const customerField = (deals: Array<DealSummary>): FilterField<"company"> => ({
  field: "company",
  name: "Customer",
  icon: <Building2 aria-hidden />,
  choices: [...new Map(deals.map(({ company }) => [company.id, company.name]))]
    .map(([value, name]) => ({ value, name }))
    .toSorted((one, other) => one.name.localeCompare(other.name)),
  gone: "Customer without deals",
  search: "Find a company…",
});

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
