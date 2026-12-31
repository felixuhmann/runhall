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
  day,
  uuid,
} from "@company/shared";
import type {
  CreateProjectInput,
  CustomerName,
  IssueStatus,
  ProjectName,
  ProjectStatus,
  WorkUpdate,
} from "@company/shared";
import { z } from "zod";
import { change } from "../../platform/stored-json.ts";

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

/** What is kept of a change. Links and milestones leave nothing, because a link can be hidden. */
export const projectEvent = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("name"), detail: change(z.string()) }),
  z.object({ kind: z.literal("summary"), detail: change(z.string().nullable()) }),
  z.object({ kind: z.literal("lead"), detail: change(uuid.nullable()) }),
  z.object({ kind: z.literal("status"), detail: change(projectStatus) }),
  z.object({ kind: z.literal("start"), detail: change(day.nullable()) }),
  z.object({ kind: z.literal("target"), detail: change(day.nullable()) }),
  /** The companies as they were called then. */
  z.object({ kind: z.literal("customer"), detail: change(customerName.nullable()) }),
  z.object({
    kind: z.literal("deal"),
    detail: z.object({ deal: customerName, added: z.boolean() }),
  }),
  z.object({ kind: z.literal("lead_left"), detail: z.object({ userId: uuid }) }),
  z.object({ kind: z.enum(["created", "trashed", "restored"]), detail: z.object({}) }),
]);
export type ProjectEvent = z.infer<typeof projectEvent>;

export function leadsIn({ kind, detail }: ProjectEvent): Array<string> {
  if (kind === "lead") {
    return [detail.from, detail.to].filter((id) => id !== null);
  }
  return kind === "lead_left" ? [detail.userId] : [];
}

export type ProjectValues = Omit<CreateProjectInput, "id">;

export interface CountedProject {
  /** In the order of their days. */
  milestones: Array<{ id: string; name: string; dueOn: string }>;
  /** Every issue of the project that is not in Trash. */
  issues: Array<{ status: IssueStatus; milestoneId: string | null }>;
}

/** A project or an objective as it is stored, with what is counted from it. */
export interface ProjectRow extends ProjectName, ProjectValues, CountedProject {
  lead: { userId: string; name: string } | null;
  /** Null while the company is in Trash, although `companyId` stays. */
  company: CustomerName | null;
  trashedAt: Date | null;
  /** Those that it serves, by name, without those in Trash. */
  objectives: Array<ProjectName>;
  /** Those that serve it, by name, without those in Trash. */
  projects: Array<{ id: string; status: ProjectStatus }>;
  latest: Pick<WorkUpdate, "health" | "by" | "at"> | null;
}
