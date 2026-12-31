import { SEARCH_LIMIT } from "@company/shared";
import type { z } from "zod";
import { filterOfCustomers } from "../../customers/by-name.rules.ts";
import { wantedBy } from "../../search/passages.service.ts";
import { reads } from "../../tools/tool.ts";
import { findProjectsTool } from "../projects.schemas.ts";
import type { FoundProject, ProjectRow } from "../projects.schemas.ts";
import { recordsOf } from "../projects.service.ts";
import { NO_CUSTOMER_HERE, objectiveForModel, projectForModel } from "../projects.text.ts";

export const findProjects = reads({
  setting: {
    title: "Find projects and objectives",
    about: "Finds them by their names and summaries.",
  },
  description:
    "Finds projects, or objectives, which are goals that projects serve. The best match of words first, or all by name without words. At most 20 of total come. customer has IDs of companies from find_customers, or none, and is only for projects. issues and completed say how much is done, without what is canceled or a duplicate.",
  input: findProjectsTool.input,
  run: async (
    { runtime, inRecords },
    { kind, words, customer = [] },
  ): Promise<z.output<typeof findProjectsTool.output> | string> => {
    if (kind === "objective" && customer.length > 0) {
      return NO_CUSTOMER_HERE;
    }
    const wanted = words === undefined ? null : await wantedBy(runtime, words);
    const forModel: (row: ProjectRow) => FoundProject =
      kind === "project" ? projectForModel : objectiveForModel;
    return inRecords(async ({ records }) => {
      const projects = recordsOf(records, kind);
      const wantedCustomers = filterOfCustomers(
        customer,
        customer.length > 0 ? await records.companies.live() : [],
      );
      if (typeof wantedCustomers === "string") {
        return wantedCustomers;
      }
      const all = (await projects.live()).filter(
        ({ company }) => customer.length === 0 || wantedCustomers.includes(company?.id ?? "none"),
      );
      if (!wanted) {
        return { total: all.length, projects: all.slice(0, SEARCH_LIMIT).map(forModel) };
      }
      const { total, found } = await projects.search(
        wanted,
        SEARCH_LIMIT,
        customer.length > 0 ? all.map(({ id }) => id) : null,
      );
      const rows = new Map(all.map((row) => [row.id, row]));
      return { total, projects: found.flatMap(({ id }) => rows.get(id) ?? []).map(forModel) };
    });
  },
});
