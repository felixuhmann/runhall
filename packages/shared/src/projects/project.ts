import { z } from "zod";
import { projectDeal } from "../deals/closing.ts";
import { linkTarget, workLink } from "../links.ts";
import { id } from "../primitives.ts";
import {
  activityLine as line,
  customerName,
  day,
  oneLine,
  projectName,
  projectRef,
  words,
  workPerson,
} from "../threads/conversation.ts";
import type { ProjectKind } from "../threads/conversation.ts";

/** What the person is called who leads a project or owns an objective, and nobody. */
export const leadName: Record<ProjectKind, string> = { project: "Lead", objective: "Owner" };
export const noLead: Record<ProjectKind, string> = { project: "No lead", objective: "No owner" };
export const NO_CUSTOMER = "No customer";

export const projectStatus = z.enum(["backlog", "planned", "in_progress", "completed", "canceled"]);
export type ProjectStatus = z.infer<typeof projectStatus>;
const statusName = {
  backlog: "Backlog",
  planned: "Planned",
  in_progress: "In progress",
  completed: "Completed",
  canceled: "Canceled",
};
export const projectStatusName: Record<ProjectKind, Record<ProjectStatus, string>> = {
  project: statusName,
  objective: { ...statusName, in_progress: "Active" },
};
const OPEN_PROJECT: ReadonlySet<ProjectStatus> = new Set(["backlog", "planned", "in_progress"]);
export const isOpenProject = (status: ProjectStatus) => OPEN_PROJECT.has(status);

/** What an issue can be put into, with its milestones in the order of their days. */
export const projectChoice = projectName.extend({
  status: projectStatus,
  leadId: id.nullable(),
  /** Its customer. Null also while that is in Trash. */
  companyId: id.nullable(),
  milestones: z.array(projectName),
});
export type ProjectChoice = z.infer<typeof projectChoice>;

const name = oneLine("Enter a name.");
const summary = oneLine("Enter a summary.").nullable();
/** The client picks the ID, so that repeating the request makes no second one. */
export const createProjectInput = z.object({
  id,
  name,
  /** One line, for lists, search and agents. */
  summary,
  leadId: id.nullable(),
  status: projectStatus,
  startOn: day.nullable(),
  targetOn: day.nullable(),
  /** The customer it is for. */
  companyId: id.nullable(),
});
export type CreateProjectInput = z.infer<typeof createProjectInput>;
/** An objective is of the team itself, so it has no customer. */
export const createObjectiveInput = createProjectInput.omit({ companyId: true });
export type CreateObjectiveInput = z.infer<typeof createObjectiveInput>;

export const milestoneInput = z.object({ name, dueOn: day });
export type MilestoneInput = z.infer<typeof milestoneInput>;

/** `from` is the value the person saw. */
const valueChanges = [
  z.object({ property: z.literal("name"), from: name, to: name }),
  z.object({ property: z.literal("summary"), from: summary, to: summary }),
  z.object({ property: z.literal("lead"), from: id.nullable(), to: id.nullable() }),
  z.object({ property: z.literal("status"), from: projectStatus, to: projectStatus }),
  z.object({ property: z.literal("start"), from: day.nullable(), to: day.nullable() }),
  z.object({ property: z.literal("target"), from: day.nullable(), to: day.nullable() }),
] as const;
export const changeProjectInput = z.discriminatedUnion("property", [
  ...valueChanges,
  z.object({ property: z.literal("customer"), from: id.nullable(), to: id.nullable() }),
  /** From null adds it with an ID that the client picks. To null deletes it. */
  z.object({
    property: z.literal("milestone"),
    id,
    from: milestoneInput.nullable(),
    to: milestoneInput.nullable(),
  }),
  z.object({ property: z.literal("link"), to: linkTarget }),
  z.object({ property: z.literal("unlink"), id }),
]);
export type ChangeProjectInput = z.infer<typeof changeProjectInput>;
export const changeObjectiveInput = z.discriminatedUnion("property", [
  ...valueChanges,
  /** Says only what should be, so doing it twice changes nothing the second time. */
  z.object({ property: z.literal("project"), projectId: id, isServed: z.boolean() }),
]);
export type ChangeObjectiveInput = z.infer<typeof changeObjectiveInput>;

/** From best to worst. */
export const workHealth = z.enum(["on_track", "at_risk", "off_track"]);
export type WorkHealth = z.infer<typeof workHealth>;
export const healthName: Record<WorkHealth, string> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
};
export const NO_UPDATE = "No update yet";
/** The client picks the ID, so that repeating the request posts nothing twice. */
export const postUpdateInput = z.object({
  id,
  health: workHealth,
  body: words("Write an update."),
});
export type PostUpdateInput = z.infer<typeof postUpdateInput>;
export const workUpdate = line.extend({ id, health: workHealth, body: z.string() });
export type WorkUpdate = z.infer<typeof workUpdate>;

/** `of` leaves out what is canceled or a duplicate. */
const progress = z.object({ done: z.int(), of: z.int() });
export type Progress = z.infer<typeof progress>;
const summaryOfBoth = projectName.extend({
  summary: z.string().nullable(),
  /** Also someone who left, when it was closed before. */
  lead: workPerson.nullable(),
  status: projectStatus,
  startOn: day.nullable(),
  targetOn: day.nullable(),
  /** The newest update, which says how it stands. */
  latest: workUpdate.pick({ health: true, by: true, at: true }).nullable(),
});
export const projectSummary = summaryOfBoth.extend({
  kind: z.literal("project"),
  /** Its customer. Null also while that is in Trash. */
  company: customerName.nullable(),
  /** Every issue that is not in Trash. */
  issueCount: z.int(),
  progress,
  /** One is done when it has issues and none of them is open. */
  milestones: progress,
});
export type ProjectSummary = z.infer<typeof projectSummary>;
export const objectiveSummary = summaryOfBoth.extend({
  kind: z.literal("objective"),
  /** Of its projects. Completing them all does not complete it. */
  progress,
});
export type ObjectiveSummary = z.infer<typeof objectiveSummary>;

const milestone = projectName.extend({ dueOn: day, progress, isDone: z.boolean() });
export type Milestone = z.infer<typeof milestone>;

const projectActivity = z.discriminatedUnion("kind", [
  line.extend({ kind: z.literal("created") }),
  line.extend({ kind: z.literal("name"), from: z.string(), to: z.string() }),
  line.extend({
    kind: z.literal("summary"),
    from: z.string().nullable(),
    to: z.string().nullable(),
  }),
  line.extend({ kind: z.literal("status"), from: projectStatus, to: projectStatus }),
  line.extend({
    kind: z.literal("lead"),
    from: workPerson.nullable(),
    to: workPerson.nullable(),
  }),
  line.extend({ kind: z.literal("start"), from: day.nullable(), to: day.nullable() }),
  line.extend({ kind: z.literal("target"), from: day.nullable(), to: day.nullable() }),
  /** With the names they had then. */
  line.extend({
    kind: z.literal("customer"),
    from: customerName.nullable(),
    to: customerName.nullable(),
  }),
  /** A deal that it came from, with the name it had then. */
  line.extend({ kind: z.literal("deal"), deal: customerName, added: z.boolean() }),
  /** `who` led it and left the workspace. */
  line.extend({ kind: z.literal("lead_left"), who: workPerson }),
  line.extend({ kind: z.literal("trashed") }),
  line.extend({ kind: z.literal("restored") }),
]);
export type ProjectActivity = z.infer<typeof projectActivity>;

const detail = {
  latest: workUpdate.nullable(),
  /** The page that is its home. Null for someone who cannot open it. */
  home: z.object({ id, title: z.string() }).nullable(),
  activity: z.array(projectActivity),
};
export const project = projectSummary.extend({
  ...detail,
  /** Without the home, and without pages that the caller cannot open. */
  links: z.array(workLink),
  /** In the order of their days. */
  milestoneDetails: z.array(milestone),
  /** Those that it serves, by name. */
  objectives: z.array(projectName),
  /** Those behind it, by name. */
  deals: z.array(projectDeal),
});
export type Project = z.infer<typeof project>;
export const objective = objectiveSummary.extend({
  ...detail,
  /** Those that serve it, by name, also canceled ones. */
  projects: z.array(projectSummary),
});
export type Objective = z.infer<typeof objective>;
export const trashedProject = projectRef.extend({ daysLeft: z.int() });
export type TrashedProject = z.infer<typeof trashedProject>;
