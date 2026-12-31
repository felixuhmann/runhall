import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { companyQuery } from "@/features/customers/api/queries";
import { customersPath, salesPath } from "@/features/customers/model/address";
import { issuesPath, viewOf } from "@/features/issues/model/address";
import type { IssueAddress } from "@/features/issues/model/address";
import { titleOf } from "@/features/issues/model/arrangement";
import { projectsPath } from "@/features/projects/model/address";
import { useShell } from "@/hooks/use-shell";
import type { ShownIssues } from "./use-issue-list.ts";

/** The list that an open issue was found in, and the way there. */
export function useWayBack(issue: Issue, list: ShownIssues) {
  const { workspace } = useShell();
  const { fromProject, fromCompany, fromSales } = list.address;
  /** The one whose issues it was opened from. It can be in another one by now. */
  const project = issue.projects.find(({ id }) => id === fromProject);
  const { data: company } = useQuery({
    ...companyQuery(workspace.id, fromCompany ?? ""),
    enabled: fromCompany !== null,
  });
  // Without a project or a company that went to Trash, so that the way back leads to a list.
  const address: IssueAddress = {
    ...list.address,
    view: viewOf(list.address),
    fromProject: project?.id ?? null,
    fromCompany: company?.id ?? null,
  };
  const area = () => {
    if (project) {
      return { label: "Projects", to: projectsPath(workspace.id) };
    }
    if (company) {
      return { label: "Companies", to: customersPath(workspace.id, "company") };
    }
    return fromSales
      ? { label: "Sales", to: salesPath(workspace.id) }
      : { label: "Issues", to: issuesPath(workspace.id) };
  };
  return {
    address,
    trail: [
      area(),
      {
        label: (project ?? company)?.name ?? titleOf(address, list.savedView),
        to: issuesPath(workspace.id, address),
      },
    ],
  };
}
