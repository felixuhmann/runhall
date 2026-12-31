import type { ProjectName } from "@company/shared";
import type { Signer } from "../../database/actors.ts";
import type { WorkspaceRecords } from "../../database/records.ts";
import { Problem } from "../../platform/problem.ts";
import { planProjectChange, saveProjectChange } from "../projects/projects.service.ts";
import type { DealRow } from "./deals.schemas.ts";

/** A project that a deal can have. One of another customer is refused. Needs the workspace alone. */
export async function projectFor(
  { companies, projects }: WorkspaceRecords,
  { name, company }: Pick<DealRow, "name"> & { company: { id: string } },
  id: string,
): Promise<ProjectName> {
  const project = await projects.find(id);
  if (!project || project.trashedAt) {
    throw new Problem("invalid");
  }
  if (project.company && project.company.id !== company.id) {
    const customer = (await companies.find(company.id))?.name ?? "";
    throw new Problem("two_customers", {
      clash: {
        project: { name: project.name, customer: project.company.name },
        deal: { name, customer },
      },
    });
  }
  return { id, name: project.name };
}

/**
 * Says on both projects that a deal left one and came to the other, and gives the customer of the
 * deal to one that has none. The deal itself says nothing here.
 */
export async function joinProject(
  records: WorkspaceRecords,
  by: Signer,
  { id: dealId, name, company, project: old }: DealRow,
  projectId: string | null,
) {
  const { projects } = records;
  const deal = { id: dealId, name };
  if (old && old.id !== projectId) {
    await projects.record(by, old.id, { kind: "deal", detail: { deal, added: false } });
  }
  if (projectId === null || old?.id === projectId) {
    return;
  }
  const row = await projects.find(projectId);
  const plan =
    row && !row.company
      ? await planProjectChange(records, row, { property: "customer", from: null, to: company.id })
      : null;
  if (plan) {
    await saveProjectChange(projects, by, plan);
  }
  await projects.record(by, projectId, { kind: "deal", detail: { deal, added: true } });
}
