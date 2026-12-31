import { z } from "zod";
import { issueSummary } from "../issues/status.ts";
import { customerName, projectName, salesRef, snippet, namedAgent } from "../names.ts";
import { UNPRINTABLE, id, printable } from "../primitives.ts";
import { routineRef } from "../routines/ref.ts";

/** `isExact` when the query is what people call this issue. At most the first one is. */
const issueMatch = issueSummary.extend({ snippet, isExact: z.boolean() });
export type IssueMatch = z.infer<typeof issueMatch>;

const projectMatch = projectName.extend({ summary: z.string().nullable() });
/** Where a contact works, or whom a deal is with, and what fits best of it or of its activity. */
const salesMatch = salesRef.extend({ company: customerName.nullable(), snippet });
export type SalesMatch = z.infer<typeof salesMatch>;

const pageMatch = z.object({
  id,
  title: z.string(),
  revision: z.int(),
  snippet,
});

const threadMatch = z.object({
  id,
  /** How it begins, or what the task was called. */
  title: z.string(),
  agent: namedAgent,
  snippet,
  /** Who wrote the snippet in a private thread, when it is history that was copied from there. */
  copiedFrom: z.string().nullable(),
  /** Whether an agent handed it over. */
  isTask: z.boolean(),
});

const routineMatch = routineRef.extend({ agent: namedAgent, snippet });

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
  routines: z.array(routineMatch),
  threads: z.array(threadMatch),
});
export type SearchResults = z.infer<typeof searchResults>;

export const searchInput = z.object({
  query: z.string().trim().min(1).max(200).regex(printable, UNPRINTABLE),
});

export type PageMatch = z.infer<typeof pageMatch>;
