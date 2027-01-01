import { issueStatus, statusName } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { dealsQuery } from "@/features/deals/api/queries";
import { labelsQuery } from "@/features/labels/api/queries";
import { projectsQuery } from "@/features/projects/api/queries";
import type { StartFilter } from "@/features/routines/model/starts";
import { peopleQuery } from "@/features/workspace/api/queries";
import { useShell } from "@/hooks/use-shell";

interface Named {
  id: string;
  name: string;
}
const noneYet: Array<Named> = [];
const abouts = { issue: "An issue", deal: "A deal", company: "A company" };

/** What someone can choose for each filter of a start. */
export function useFilterOptions(isOfDeal: boolean): Record<StartFilter, Array<Named>> {
  const { workspace } = useShell();
  const deals = useQuery({ ...dealsQuery(workspace.id), enabled: isOfDeal });
  const { data: label = noneYet } = useQuery(labelsQuery(workspace.id));
  const { data: project = noneYet } = useQuery(projectsQuery(workspace.id));
  const people = useQuery(peopleQuery(workspace.id));
  const members = (people.data?.members ?? []).map(({ userId: id, name }) => ({ id, name }));
  return {
    stage: deals.data?.stages ?? noneYet,
    status: issueStatus.options.map((id) => ({ id, name: statusName[id] })),
    label,
    project,
    owner: members,
    assignee: members,
    about: Object.entries(abouts).map(([id, name]) => ({ id, name })),
  };
}
