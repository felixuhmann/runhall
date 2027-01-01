import { z } from "zod";
import { namedAgent, customerName, label as issueLabel } from "../names.ts";
import { id } from "../primitives.ts";
import { projectChoice } from "../projects/project.ts";
import { savedViewOf } from "../views/saved-view.ts";
import { dealChoice } from "./issue.ts";
import { isOpen, issuePriority, issueStatus, issueSummary } from "./status.ts";

export const NONE = "none";

/** Values of one field are alternatives, and all fields have to fit. An empty field allows everything. */
export const issueFilter = z.object({
  status: z.array(issueStatus),
  priority: z.array(issuePriority),
  /** `me` is whoever looks, so that a filter means the same for everyone it is sent to. */
  assignee: z.array(z.union([z.enum(["me", NONE]), id])),
  agent: z.array(z.union([z.literal(NONE), id])),
  label: z.array(z.union([z.literal(NONE), id])),
  project: z.array(z.union([z.literal(NONE), id])),
  /** `any` are the follow-ups of open deals. */
  deal: z.array(z.union([z.enum(["any", NONE]), id])),
  customer: z.array(z.union([z.literal(NONE), id])),
  due: z.array(z.enum(["overdue", "week", NONE])),
});
export type IssueFilter = z.infer<typeof issueFilter>;
export const dueName: Record<IssueFilter["due"][number], string> = {
  overdue: "Overdue",
  week: "Due this week",
  none: "No due day",
};
export const noFilter: IssueFilter = {
  status: [],
  priority: [],
  assignee: [],
  agent: [],
  label: [],
  project: [],
  deal: [],
  customer: [],
  due: [],
};

export const issueGroup = z.enum([
  "status",
  "priority",
  "assignee",
  "agent",
  "label",
  "project",
  "customer",
  "due",
]);
export type IssueGroup = z.infer<typeof issueGroup>;
export const issueOrder = z.enum(["priority", "manual", "newest", "due"]);
export type IssueOrder = z.infer<typeof issueOrder>;
export const issueLayout = z.enum(["list", "board"]);
export type IssueLayout = z.infer<typeof issueLayout>;
const issueArrangement = z.object({
  /** An issue has to fit all of them, such as that of a view and that of the person. */
  filters: z.array(issueFilter),
  group: issueGroup,
  order: issueOrder,
  layout: issueLayout,
});
export type IssueArrangement = z.infer<typeof issueArrangement>;

export const issueView = z.enum(["mine", "active", "backlog", "all"]);
export type IssueView = z.infer<typeof issueView>;
export const VIEW_FILTER: Record<IssueView, IssueFilter> = {
  mine: { ...noFilter, status: issueStatus.options.filter(isOpen), assignee: ["me"] },
  active: { ...noFilter, status: ["todo", "in_progress", "in_review"] },
  backlog: { ...noFilter, status: ["backlog"] },
  all: noFilter,
};

/**
 * How a view shows issues. `view` is the one it began from, and an issue has to fit both.
 * It is stored, so a change to it or to a filter needs a migration of `saved_view.settings`.
 */
export const issueViewSettings = issueFilter.extend({
  view: issueView,
  group: issueGroup,
  order: issueOrder,
  layout: issueLayout,
});
export type IssueViewSettings = z.infer<typeof issueViewSettings>;
export const savedIssueView = savedViewOf("issue", issueViewSettings);
export type SavedIssueView = z.infer<typeof savedIssueView>;

/** Where a list ends, for asking what changed after it. Digits that always fit the database. */
const cursor = z.string().regex(/^\d{1,18}$/u);
export const issuesInput = z.object({ since: cursor.nullable() });
export const issueList = z.object({
  cursor,
  /** Whether these are all there are, or only what changed. */
  all: z.boolean(),
  issuePrefix: z.string(),
  issues: z.array(issueSummary),
  gone: z.array(id),
  /** Always all of the workspace, by name. */
  labels: z.array(issueLabel),
  /** Always all that work on an issue here, also those that the caller cannot use. */
  agents: z.array(namedAgent),
  /** Always all that are not in Trash, by name. */
  projects: z.array(projectChoice),
  /** Always those that an issue stands on, by name, without those in Trash. */
  deals: z.array(dealChoice),
  /** Always those that these projects, these deals or an issue have as customer, by name, without those in Trash. */
  companies: z.array(customerName),
  /** Always all of the workspace, by name. */
  views: z.array(savedIssueView),
});
export type IssueList = z.infer<typeof issueList>;
