import { PAGE_BODY_LENGTH } from "@company/shared";
import type { Lookup } from "@company/shared";
import { z } from "zod";

/** How many characters of a page one request returns. */
const PART_LENGTH = 20_000;

/** What the two tools take and return. A page that cannot be opened returns `NOT_FOUND` instead. */
export const searchPagesTool = {
  input: z.object({ query: z.string() }),
  output: z.object({
    pages: z.array(z.object({ id: z.string(), title: z.string(), snippet: z.string() })),
  }),
};
export const readPageTool = {
  input: z.object({ pageId: z.string(), from: z.int().min(0).max(PAGE_BODY_LENGTH).optional() }),
  output: z.object({
    id: z.string(),
    title: z.string(),
    lastEdit: z.object({ by: z.string(), at: z.string() }),
    text: z.string(),
    more: z.string().optional(),
  }),
};
export const NOT_FOUND = "There is no page with this ID.";

/** One part of a long text, and how to ask for the next. */
export function partOf(text: string, from = 0) {
  const end = from + PART_LENGTH;
  return {
    // A cut can halve a character, which PostgreSQL cannot store.
    text: text.slice(from, end).toWellFormed(),
    ...(end < text.length && {
      more: `The page has ${text.length} characters. Read on with from: ${end}.`,
    }),
  };
}

/** How the screen shows a tool call. `output` is undefined until the tool returns. */
export function lookupOf(
  { toolName, input }: { toolName: string; input: unknown },
  output?: unknown,
): Lookup | null {
  const isDone = output !== undefined;
  if (toolName === "search_pages") {
    const { data: call } = searchPagesTool.input.safeParse(input);
    const { data: result } = searchPagesTool.output.safeParse(output);
    return (
      (call && {
        kind: "search",
        query: call.query,
        found: isDone ? (result?.pages.length ?? 0) : null,
      }) ??
      null
    );
  }
  const { data: page } = readPageTool.output.safeParse(output);
  return toolName === "read_page"
    ? { kind: "read", page: page ? { id: page.id, title: page.title } : null, isDone }
    : null;
}
