import { z } from "zod";
import { pageMatch, projectName, snippet, threadMatch } from "./contracts.ts";
import { issueSummary } from "./issue-contracts.ts";

/** `isExact` when the query is what people call this issue. At most the first one is. */
export const issueMatch = issueSummary.extend({ snippet, isExact: z.boolean() });
export type IssueMatch = z.infer<typeof issueMatch>;

/** The best match first in each list. */
export const searchResults = z.object({
  pages: z.array(pageMatch),
  issuePrefix: z.string(),
  issues: z.array(issueMatch),
  projects: z.array(projectName.extend({ summary: z.string().nullable() })),
  threads: z.array(threadMatch),
});
export type SearchResults = z.infer<typeof searchResults>;
