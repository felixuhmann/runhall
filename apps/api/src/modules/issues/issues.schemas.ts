import {
  PAGE_BODY_LENGTH,
  customerName,
  issueFilter,
  issueName,
  issueOrder,
  issuePriority,
  issueSide,
  issueStatus,
  projectName,
  day,
  relationSide,
} from "@company/shared";
import { z } from "zod";

const described = issueName.extend({
  status: issueStatus,
  priority: issuePriority,
  assignee: z.string().nullable(),
  /** Works on it beside the assignee. */
  agent: z.string().nullable(),
  due: z.string().nullable(),
  labels: z.array(z.string()),
  project: z.string().nullable(),
  milestone: z.string().nullable(),
  deal: z.string().nullable(),
  /** That of `customerOf`. */
  customer: z.string().nullable(),
});
const related = z.object({ key: z.string(), title: z.string(), status: issueStatus });
/** The filter that people have, with names in place of IDs. */
const namedFilter = issueFilter
  .extend({
    assignee: z.array(z.string()),
    agent: z.array(z.string()),
    label: z.array(z.string()),
    project: z.array(z.string()),
    deal: z.array(z.string()),
    customer: z.array(z.string()),
  })
  .partial();
export type NamedFilter = z.infer<typeof namedFilter>;
export const findIssuesTool = {
  input: namedFilter.extend({ words: z.string().optional(), order: issueOrder.optional() }),
  output: z.object({
    /** How many fit, also those that are not here. */
    total: z.int(),
    issues: z.array(described.extend({ found: z.string().optional() })),
  }),
};
export const readIssueTool = {
  input: z.object({
    issue: z.string(),
    from: z.int().min(0).max(PAGE_BODY_LENGTH).optional(),
    olderComments: z.int().min(0).optional(),
  }),
  output: described.extend({
    project: projectName.nullable(),
    milestone: projectName.nullable(),
    deal: customerName.nullable(),
    customer: customerName.nullable(),
    /** None of these are in Trash. */
    parent: related.nullable(),
    subIssues: z.object({ done: z.int(), of: z.int(), issues: z.array(related) }),
    relations: z.array(related.extend({ side: issueSide })),
    createdBy: z.string(),
    lastEdit: z.object({ by: z.string(), at: z.string() }),
    text: z.string(),
    more: z.string().optional(),
    /** The oldest first. `replyTo` is the comment that it answers. */
    comments: z.array(
      z.object({
        id: z.string(),
        by: z.string(),
        at: z.string(),
        text: z.string(),
        replyTo: z.string().optional(),
      }),
    ),
    moreComments: z.string().optional(),
  }),
};
/** What a tool that saves an issue gives back. */
export const changedIssue = z.object({ text: z.string(), issue: issueName });
export type ChangedIssue = z.infer<typeof changedIssue>;

export const isDay = (due: string | null) => day.nullable().safeParse(due).success;
export const NO_DAY = "due must be a day such as 2027-01-05.";

export const person = z.string().nullable().optional();
export const labelNames = z.array(z.string()).optional();
export const parentKey = z.string().nullable().optional();
export const placeId = z.string().nullable().optional();
export const changeInput = z.object({
  issue: z.string(),
  title: z.string().optional(),
  edits: z.array(z.object({ old: z.string(), new: z.string() })).optional(),
  status: issueStatus.optional(),
  priority: issuePriority.optional(),
  assignee: person,
  due: z.string().nullable().optional(),
  addLabels: labelNames,
  removeLabels: labelNames,
  parent: parentKey,
  project: placeId,
  milestone: placeId,
  deal: placeId,
  customer: placeId,
  relation: z.object({ side: relationSide, issue: z.string(), on: z.boolean() }).optional(),
});

export const madeLabel = z.object({ text: z.string(), label: z.object({ id: z.string() }) });
