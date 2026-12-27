import { PAGE_BODY_LENGTH, readerNames } from "@company/shared";
import type { Change, Lookup } from "@company/shared";
import { z } from "zod";

const PART_LENGTH = 20_000;

export const searchPagesTool = {
  input: z.object({ query: z.string() }),
  output: z.object({
    pages: z.array(z.object({ id: z.string(), title: z.string(), snippet: z.string() })),
  }),
};
const pageName = z.object({ id: z.string(), title: z.string() });
export const readPageTool = {
  input: z.object({ pageId: z.string(), from: z.int().min(0).max(PAGE_BODY_LENGTH).optional() }),
  output: z.object({
    id: z.string(),
    title: z.string(),
    lastEdit: z.object({ by: z.string(), at: z.string() }),
    parent: pageName.optional(),
    related: z.array(pageName),
    readers: readerNames,
    text: z.string(),
    more: z.string().optional(),
  }),
};
/** The largest INTEGER in PostgreSQL. Looking up a larger position fails instead of finding nothing. */
const MAX_POSITION = 2_147_483_647;
export const readStepTool = {
  input: z.object({ step: z.int().positive().max(MAX_POSITION), from: z.int().min(0).optional() }),
};
/** What `write_page` and `edit_page` give back. The page is null when nothing was saved. */
export const written = z.object({
  text: z.string(),
  page: pageName.extend({ revision: z.int(), readers: readerNames }).nullable(),
});
export type Written = z.infer<typeof written>;

/** What `organize_thread` gives back, and whether that changed the thread. */
const organized = z.object({ text: z.string(), isDone: z.boolean() });
export type Organized = z.infer<typeof organized>;

export const NOT_FOUND = "There is no page with this ID.";

export function partOf(text: string, from = 0) {
  const end = from + PART_LENGTH;
  return {
    // A cut can halve a character, which PostgreSQL cannot store.
    text: text.slice(from, end).toWellFormed(),
    ...(end < text.length && {
      more: `The text has ${text.length} characters. Read on with from: ${end}.`,
    }),
  };
}

const escaped = (text: string) => text.replaceAll(/[\\[\]]/gu, String.raw`\$&`);

/** A tool result as Markdown for the person who asked. */
export function resultOf(output: unknown): string {
  const { data: found } = searchPagesTool.output.safeParse(output);
  if (found) {
    return (
      found.pages
        .map(
          ({ id, title, snippet }) =>
            `- [${escaped(title)}](page:${id}) ${snippet.replaceAll(/\s+/gu, " ")}`,
        )
        .join("\n") || "It found no pages."
    );
  }
  const { data: part } = z.object({ text: z.string() }).safeParse(output);
  return part?.text ?? (typeof output === "string" ? output : "");
}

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
  if (toolName === "read_step") {
    const { data: call } = readStepTool.input.safeParse(input);
    return call ? { kind: "step", position: call.step } : null;
  }
  const { data: page } = pageName.safeParse(output);
  return toolName === "read_page"
    ? { kind: "read", page: page ? { id: page.id, title: page.title } : null, isDone }
    : null;
}

/** What a call did to a page or a thread. Null for calls that do something else. */
export function writtenBy({ tool, output }: { tool: string; output: unknown }): Change | null {
  if (tool === "organize_thread") {
    // Words alone say why it never ran.
    return typeof output === "string"
      ? { kind: "organized", text: output, isDone: false }
      : { kind: "organized", ...organized.parse(output) };
  }
  if (tool !== "write_page" && tool !== "edit_page") {
    return null;
  }
  const page = written.safeParse(output).data?.page;
  return {
    kind: "page",
    isNew: tool === "write_page",
    page: page ? { id: page.id, title: page.title, readers: page.readers } : null,
  };
}
