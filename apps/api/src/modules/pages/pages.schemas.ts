import {
  customerName,
  projectRef,
  PAGE_BODY_LENGTH,
  readerNames,
  routineRef,
  salesRef,
} from "@company/shared";
import { z } from "zod";

export const searchPagesTool = {
  input: z.object({ query: z.string() }),
  output: z.object({
    pages: z.array(z.object({ id: z.string(), title: z.string(), snippet: z.string() })),
    sales: z.array(salesRef.extend({ company: z.string().nullable(), snippet: z.string() })),
    /** `agent` is the name of the one whose routine it is. */
    routines: z.array(routineRef.extend({ agent: z.string(), snippet: z.string() })),
  }),
};
export const pageName = z.object({ id: z.string(), title: z.string() });
export const readPageTool = {
  input: z.object({ pageId: z.string(), from: z.int().min(0).max(PAGE_BODY_LENGTH).optional() }),
  output: z.object({
    id: z.string(),
    title: z.string(),
    lastEdit: z.object({ by: z.string(), at: z.string() }),
    parent: pageName.optional(),
    related: z.array(pageName),
    projects: z.array(projectRef),
    companies: z.array(customerName),
    deals: z.array(customerName),
    readers: readerNames,
    text: z.string(),
    more: z.string().optional(),
  }),
};

/** What `write_page` and `edit_page` give back. The page is null when nothing was saved. */
export const written = z.object({
  text: z.string(),
  page: pageName.extend({ revision: z.int(), readers: readerNames }).nullable(),
});
export type Written = z.infer<typeof written>;
