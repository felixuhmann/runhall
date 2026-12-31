import {
  customerName,
  dealState,
  projectKind,
  projectName,
  projectRef,
  projectStatus,
  projectSummary,
  searchInput,
  workHealth,
} from "@company/shared";
import { z } from "zod";

export const { progress } = projectSummary.shape;
const latest = z.object({ health: workHealth, by: z.string(), at: z.string() });
const described = projectName.extend({
  summary: z.string().nullable(),
  status: projectStatus,
  lead: z.string().nullable(),
  start: z.string().nullable(),
  target: z.string().nullable(),
  /** The newest update. */
  latest: latest.nullable(),
});
export const aProject = described.extend({
  kind: z.literal("project"),
  customer: customerName.nullable(),
  issues: progress,
  milestones: progress,
});
/** `completed` counts its projects. */
export const anObjective = described.extend({ kind: z.literal("objective"), completed: progress });
const page = z.object({ id: z.string(), title: z.string() });

export const findProjectsTool = {
  input: z.object({
    kind: projectKind,
    words: searchInput.shape.query.optional(),
    customer: z.array(z.string()).optional(),
  }),
  output: z.object({
    /** How many fit, also those that are not here. */
    total: z.int(),
    projects: z.array(z.discriminatedUnion("kind", [aProject, anObjective])),
  }),
};
export type FoundProject = z.infer<typeof findProjectsTool.output>["projects"][number];
const whole = {
  latest: latest.extend({ text: z.string() }).nullable(),
  /** Null when the reader cannot open it. */
  home: page.nullable(),
};
export const readProjectTool = {
  input: z.object({ kind: projectKind, id: z.string() }),
  output: z.discriminatedUnion("kind", [
    aProject.extend({
      ...whole,
      milestones: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          due: z.string(),
          issues: progress,
          /** It has issues, and all are closed, also as canceled or duplicates. */
          isDone: z.boolean(),
        }),
      ),
      objectives: z.array(projectName),
      /** The deals behind it. Amounts are in the currency itself. */
      deals: z.array(
        projectName.extend({
          state: dealState,
          once: z.number().nullable(),
          monthly: z.number().nullable(),
        }),
      ),
      links: z.array(
        z.union([
          /** `id` is of the link. */
          page.extend({ pageId: z.string() }),
          z.object({ id: z.string(), title: z.string(), url: z.string() }),
        ]),
      ),
    }),
    anObjective.extend({ ...whole, projects: z.array(aProject) }),
  ]),
};
/** What a tool that saves a project or an objective gives back. */
export const changedProject = z.object({ text: z.string(), project: projectRef });
export type ChangedProject = z.infer<typeof changedProject>;
