import {
  NOBODY,
  NO_AGENT,
  NO_CUSTOMER,
  NO_DEAL,
  NO_LABEL,
  NO_PROJECT,
  PAGE_BODY_LENGTH,
  customerName,
  dueName,
  issueFilter,
  issueName,
  issueOrder,
  issuePriority,
  issueSide,
  issueStatus,
  priorityName,
  projectName,
  statusName,
} from "@company/shared";
import type { Lookup } from "@company/shared";
import { z } from "zod";
import { idsInWords, isAny } from "./filter-by-name.rules.ts";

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

const said = (names: Array<string>, own: Record<string, string>) =>
  names.map((name) => own[name.trim().toLowerCase()] ?? name.trim());
/** A filter as people read it above their own list. The names of its projects, deals and customers come from what was found. */
const filterInWords = (
  {
    status = [],
    priority = [],
    assignee = [],
    agent = [],
    label = [],
    project = [],
    deal = [],
    customer = [],
    due = [],
  }: NamedFilter,
  found: Array<{ project: string | null; deal: string | null; customer: string | null }>,
) => [
  ...status.map((value) => statusName[value]),
  ...priority.map((value) => priorityName[value]),
  ...said(assignee, { me: "Me", none: NOBODY }),
  ...said(agent, { none: NO_AGENT }),
  ...said(label, { none: NO_LABEL }),
  ...idsInWords(
    project,
    found.map((it) => it.project),
    { one: "A project", none: NO_PROJECT },
  ),
  ...(deal.some(isAny) ? ["Any deal"] : []),
  ...idsInWords(
    deal.filter((value) => !isAny(value)),
    found.map((it) => it.deal),
    { one: "A deal", none: NO_DEAL },
  ),
  ...idsInWords(
    customer,
    found.map((it) => it.customer),
    { one: "A customer", none: NO_CUSTOMER },
  ),
  ...due.map((value) => dueName[value]),
];

export function issueLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  const isDone = output !== undefined;
  if (toolName === "find_issues") {
    const { data: call } = findIssuesTool.input.safeParse(input);
    const { data: result } = findIssuesTool.output.safeParse(output);
    return call
      ? {
          kind: "issues",
          query: call.words?.trim() || null,
          filter: filterInWords(call, result?.issues ?? []),
          // A refusal is no search that found nothing.
          found: result?.total ?? null,
        }
      : null;
  }
  return toolName === "read_issue"
    ? { kind: "issue", issue: issueName.safeParse(output).data ?? null, isDone }
    : null;
}
