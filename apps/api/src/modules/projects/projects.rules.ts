import {
  customerName,
  day,
  isOpen,
  isOpenProject,
  progressOf,
  projectStatus,
  uuid,
} from "@company/shared";
import type {
  CreateProjectInput,
  CustomerName,
  IssueStatus,
  Progress,
  ProjectActivity,
  ProjectName,
  ProjectStatus,
  WorkUpdate,
} from "@company/shared";
import { z } from "zod";
import { change } from "../issues/activity.rules.ts";

export const OPEN_PROJECT_STATUSES = projectStatus.options.filter(isOpenProject);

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

type Signed = Pick<ProjectActivity, "by" | "at" | "thread">;

export function toProjectActivity(
  { by, at, thread, kind, detail }: Signed & ProjectEvent,
  nameOf: (userId: string) => string,
): ProjectActivity {
  const signed = { by, at, thread };
  const person = (userId: string) => ({ userId, name: nameOf(userId) });
  const anyone = (userId: string | null) => (userId === null ? null : person(userId));
  switch (kind) {
    case "lead":
      return { kind, ...signed, from: anyone(detail.from), to: anyone(detail.to) };
    case "lead_left":
      return { kind, ...signed, who: person(detail.userId) };
    case "status":
      return { kind, ...signed, ...detail };
    case "name":
      return { kind, ...signed, ...detail };
    case "customer":
      return { kind, ...signed, ...detail };
    case "deal":
      return { kind, ...signed, ...detail };
    case "summary":
    case "start":
    case "target":
      return { kind, ...signed, ...detail };
    default:
      return { kind, ...signed };
  }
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

/** Of an objective. A project that was canceled is not in the way. */
export function countProjects(projects: Array<{ status: ProjectStatus }>): Progress {
  const counted = projects.filter(({ status }) => status !== "canceled");
  return {
    done: counted.filter(({ status }) => status === "completed").length,
    of: counted.length,
  };
}

/** Closing the last issue finishes a milestone. Nothing finishes a project but a person or an agent. */
export function countProject({ milestones, issues }: CountedProject) {
  const milestoneDetails = milestones.map((milestone) => {
    const own = issues.filter(({ milestoneId }) => milestoneId === milestone.id);
    return {
      ...milestone,
      progress: progressOf(own),
      isDone: own.length > 0 && !own.some(({ status }) => isOpen(status)),
    };
  });
  return {
    issueCount: issues.length,
    progress: progressOf(issues),
    milestones: {
      done: milestoneDetails.filter(({ isDone }) => isDone).length,
      of: milestones.length,
    },
    milestoneDetails,
  };
}
