import type { z } from "zod";
import { reads } from "../../tools/tool.ts";
import { projectWith } from "../by-name.service.ts";
import { countProject } from "../projects.rules.ts";
import { readProjectTool } from "../projects.schemas.ts";
import { recordsOf } from "../projects.service.ts";
import { objectiveForModel, projectForModel } from "../projects.text.ts";

export const readProject = reads({
  setting: {
    title: "Read projects and objectives",
    about: "Opens one with its latest update and what belongs to it.",
  },
  description:
    "Returns a project with its customer, its milestones by day, its links, the objectives it serves and the deals behind it, or an objective with its projects. home is a page: open it with read_page and write it with edit_page. Pages that you cannot open are left out.",
  input: readProjectTool.input,
  run: ({ inRecords }, { kind, id: given }) =>
    inRecords(async ({ records }): Promise<z.output<typeof readProjectTool.output> | string> => {
      const row = await projectWith(records, kind, given);
      if (typeof row === "string") {
        return row;
      }
      const projects = recordsOf(records, kind);
      const { home, links } = await projects.links(row.id);
      const [update] = await projects.updates(row.id, 1);
      const latest = update
        ? { health: update.health, by: update.by.name, at: update.at, text: update.body }
        : null;
      if (kind === "objective") {
        const served = await records.projects.withIds(row.projects.map(({ id }) => id));
        return {
          ...objectiveForModel(row),
          latest,
          home,
          projects: served.map(projectForModel),
        };
      }
      return {
        ...projectForModel(row),
        latest,
        milestones: countProject(row).milestoneDetails.map(
          ({ id, name, dueOn, progress, isDone }) => ({
            id,
            name,
            due: dueOn,
            issues: progress,
            isDone,
          }),
        ),
        objectives: row.objectives,
        deals: (await records.deals.ofProject(row.id)).map(({ once, monthly, ...deal }) => ({
          ...deal,
          once: once === null ? null : once / 100,
          monthly: monthly === null ? null : monthly / 100,
        })),
        home,
        links: links.map((link) =>
          link.kind === "page"
            ? { id: link.id, title: link.title, pageId: link.pageId }
            : { id: link.id, title: link.title, url: link.url },
        ),
      };
    }),
});
