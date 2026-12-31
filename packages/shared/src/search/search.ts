import { z } from "zod";
import { issueSummary } from "../issues/issue.ts";
import {
  customerName,
  pageMatch,
  projectName,
  salesRef,
  snippet,
  threadMatch,
} from "../threads/conversation.ts";

/** `isExact` when the query is what people call this issue. At most the first one is. */
export const issueMatch = issueSummary.extend({ snippet, isExact: z.boolean() });
export type IssueMatch = z.infer<typeof issueMatch>;

const projectMatch = projectName.extend({ summary: z.string().nullable() });
/** Where a contact works, or whom a deal is with, and what fits best of it or of its activity. */
const salesMatch = salesRef.extend({ company: customerName.nullable(), snippet });
export type SalesMatch = z.infer<typeof salesMatch>;
/** The best match first in each list. */
export const searchResults = z.object({
  pages: z.array(pageMatch),
  issuePrefix: z.string(),
  issues: z.array(issueMatch),
  projects: z.array(projectMatch),
  objectives: z.array(projectMatch),
  companies: z.array(salesMatch),
  contacts: z.array(salesMatch),
  deals: z.array(salesMatch),
  threads: z.array(threadMatch),
});
export type SearchResults = z.infer<typeof searchResults>;
