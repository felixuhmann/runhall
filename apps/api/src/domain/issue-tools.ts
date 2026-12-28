import { issueName, issuePriority, issueStatus, PAGE_BODY_LENGTH } from "@company/shared";
import type { Lookup } from "@company/shared";
import { z } from "zod";

const described = issueName.extend({
  status: issueStatus,
  priority: issuePriority,
  assignee: z.string().nullable(),
  due: z.string().nullable(),
});
export const findIssuesTool = {
  input: z.object({ words: z.string().optional() }),
  output: z.object({ issues: z.array(described.extend({ found: z.string().optional() })) }),
};
export const readIssueTool = {
  input: z.object({
    issue: z.string(),
    from: z.int().min(0).max(PAGE_BODY_LENGTH).optional(),
    olderComments: z.int().min(0).optional(),
  }),
  output: described.extend({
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

export function issueLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  const isDone = output !== undefined;
  if (toolName === "find_issues") {
    const { data: call } = findIssuesTool.input.safeParse(input);
    const { data: result } = findIssuesTool.output.safeParse(output);
    return call
      ? {
          kind: "issues",
          query: call.words?.trim() || null,
          found: isDone ? (result?.issues.length ?? 0) : null,
        }
      : null;
  }
  return toolName === "read_issue"
    ? { kind: "issue", issue: issueName.safeParse(output).data ?? null, isDone }
    : null;
}
