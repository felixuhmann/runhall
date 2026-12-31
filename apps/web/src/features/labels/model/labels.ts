import type { Label } from "@company/shared";
import { countCustomers } from "@/features/customers/model/names";

/** All to choose from. One that somebody just made can come with what has it before the list does. */
export const labelsWith = (known: Array<Label>, own: Array<Label>) => [
  ...known,
  ...own.filter(({ id }) => !known.some((label) => label.id === id)),
];

/** The one label that a choice in a picker put on or took away. */
export function labelChange(from: Array<string>, to: Array<string>) {
  const added = to.find((id) => !from.includes(id));
  const removed = from.find((id) => !to.includes(id));
  return {
    property: "label" as const,
    labelId: added ?? removed ?? "",
    isOn: added !== undefined,
  };
}

/** Who loses a label when it is deleted. Issues are named also when no one has it. */
export function describeLoss({
  issue,
  ...customers
}: {
  issue: number;
  company: number;
  deal: number;
}) {
  const total = customers.company + customers.deal;
  const losing = [
    ...(issue > 0 || total === 0 ? [issue === 1 ? "1 issue" : `${issue} issues`] : []),
    ...(total > 0 ? [countCustomers(customers)] : []),
  ].join(" and ");
  return `${losing} ${issue + total === 1 ? "loses" : "lose"} it.`;
}
