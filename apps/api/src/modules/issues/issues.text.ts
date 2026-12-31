import {
  NOBODY,
  NO_AGENT,
  NO_CUSTOMER,
  NO_DEAL,
  NO_LABEL,
  NO_PROJECT,
  dueName,
  issueName,
  priorityName,
  statusName,
} from "@company/shared";
import type { Change, Lookup } from "@company/shared";
import { idsInWords, isAny } from "../tools/wording.text.ts";
import { findIssuesTool, madeLabel } from "./issues.schemas.ts";
import type { NamedFilter } from "./issues.schemas.ts";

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

/** What a card for Trash says of an issue that has some. */
export const SUB_ISSUES = "Its sub-issues";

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

export const didToIssue = {
  create_issue: "created",
  change_issue: "changed",
  comment_on_issue: "commented",
} as const;

export function labelChange(tool: string, output: unknown): Change | null {
  if (tool !== "create_label") {
    return null;
  }
  const saved = madeLabel.safeParse(output).data;
  return { kind: "label", text: saved?.text ?? String(output), isDone: saved !== undefined };
}
