import { z } from "zod";
import { oneLine, projectName, uuid as id } from "./contracts.ts";
import { activityLine as line, day, issuePerson } from "./issue-contracts.ts";

export const projectStatus = z.enum(["backlog", "planned", "in_progress", "completed", "canceled"]);
export type ProjectStatus = z.infer<typeof projectStatus>;
export const projectStatusName: Record<ProjectStatus, string> = {
  backlog: "Backlog",
  planned: "Planned",
  in_progress: "In progress",
  completed: "Completed",
  canceled: "Canceled",
};
const OPEN: ReadonlySet<ProjectStatus> = new Set(["backlog", "planned", "in_progress"]);
export const isOpenProject = (status: ProjectStatus) => OPEN.has(status);

const name = oneLine("Enter a name.");
const summary = oneLine("Enter a summary.").nullable();
/** The client picks the ID, so that repeating the request makes no second project. */
export const createProjectInput = z.object({
  id,
  name,
  /** One line, for lists, search and agents. */
  summary,
  leadId: id.nullable(),
  status: projectStatus,
  startOn: day.nullable(),
  targetOn: day.nullable(),
});
export type CreateProjectInput = z.infer<typeof createProjectInput>;

const milestoneInput = z.object({ name, dueOn: day });
export type MilestoneInput = z.infer<typeof milestoneInput>;

/** As a browser writes the address, or null when it is none of the web. */
export function webAddress(text: string): string | null {
  const url = URL.canParse(text) ? new URL(text) : null;
  return url?.protocol === "https:" || url?.protocol === "http:" ? url.href : null;
}
const url = z
  .string()
  .trim()
  .overwrite((text) => webAddress(text) ?? "")
  .min(1, "Enter an address that starts with https://.")
  .max(2000, "Use 2,000 characters or fewer.");
export const projectTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page"), pageId: id }),
  z.object({ kind: z.literal("web"), url, title: oneLine("Enter a title.") }),
]);
export type ProjectTarget = z.infer<typeof projectTarget>;

/** `from` is the value the person saw. */
export const changeProjectInput = z.discriminatedUnion("property", [
  z.object({ property: z.literal("name"), from: name, to: name }),
  z.object({ property: z.literal("summary"), from: summary, to: summary }),
  z.object({ property: z.literal("lead"), from: id.nullable(), to: id.nullable() }),
  z.object({ property: z.literal("status"), from: projectStatus, to: projectStatus }),
  z.object({ property: z.literal("start"), from: day.nullable(), to: day.nullable() }),
  z.object({ property: z.literal("target"), from: day.nullable(), to: day.nullable() }),
  /** From null adds it with an ID that the client picks. To null deletes it. */
  z.object({
    property: z.literal("milestone"),
    id,
    from: milestoneInput.nullable(),
    to: milestoneInput.nullable(),
  }),
  z.object({ property: z.literal("link"), to: projectTarget }),
  z.object({ property: z.literal("unlink"), id }),
]);
export type ChangeProjectInput = z.infer<typeof changeProjectInput>;

/** `of` leaves out what is canceled or a duplicate. */
const progress = z.object({ done: z.int(), of: z.int() });
export type Progress = z.infer<typeof progress>;
export const projectSummary = projectName.extend({
  summary: z.string().nullable(),
  /** Also someone who left, when the project was closed before. */
  lead: issuePerson.nullable(),
  status: projectStatus,
  startOn: day.nullable(),
  targetOn: day.nullable(),
  /** Every issue that is not in Trash. */
  issueCount: z.int(),
  progress,
  /** One is done when it has issues and none of them is open. */
  milestones: progress,
});
export type ProjectSummary = z.infer<typeof projectSummary>;

const projectLink = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page"), id, pageId: id, title: z.string() }),
  z.object({ kind: z.literal("web"), id, url: z.string(), title: z.string() }),
]);
export type ProjectLink = z.infer<typeof projectLink>;
const milestone = projectName.extend({ dueOn: day, progress, isDone: z.boolean() });
export type Milestone = z.infer<typeof milestone>;

export const projectActivity = z.discriminatedUnion("kind", [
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
    from: issuePerson.nullable(),
    to: issuePerson.nullable(),
  }),
  line.extend({ kind: z.literal("start"), from: day.nullable(), to: day.nullable() }),
  line.extend({ kind: z.literal("target"), from: day.nullable(), to: day.nullable() }),
  /** `who` led it and left the workspace. */
  line.extend({ kind: z.literal("lead_left"), who: issuePerson }),
  line.extend({ kind: z.literal("trashed") }),
  line.extend({ kind: z.literal("restored") }),
]);
export type ProjectActivity = z.infer<typeof projectActivity>;

export const project = projectSummary.extend({
  /** The page that is its home. Null for someone who cannot open it. */
  home: z.object({ id, title: z.string() }).nullable(),
  /** Without the home, and without pages that the caller cannot open. */
  links: z.array(projectLink),
  /** In the order of their days. */
  milestoneDetails: z.array(milestone),
  activity: z.array(projectActivity),
});
export type Project = z.infer<typeof project>;
export const trashedProject = projectName.extend({ daysLeft: z.int() });
export type TrashedProject = z.infer<typeof trashedProject>;
