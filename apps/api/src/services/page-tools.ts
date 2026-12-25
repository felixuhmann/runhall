import { searchPagesInput } from "@company/shared";
import { tool } from "ai";
import { z } from "zod";
import { NOT_FOUND, partOf, readPageTool, searchPagesTool } from "../domain/lookup.ts";
import { readPage, searchPages } from "./pages.ts";
import { isProblem } from "./problem.ts";
import type { Runtime } from "./runtime.ts";

/** Reads as this person, with the access they have at the moment of each call. */
export const pageTools = (runtime: Runtime, userId: string, workspaceId: string) => ({
  search_pages: tool({
    description:
      "Finds pages whose title or text contains the words, best match first. It matches words and their English forms, not meaning.",
    inputSchema: searchPagesTool.input,
    execute: async (input): Promise<z.output<typeof searchPagesTool.output>> => {
      const { data } = searchPagesInput.safeParse(input);
      const pages = data ? await searchPages(runtime, { id: userId }, workspaceId, data.query) : [];
      return {
        pages: pages.map(({ id, title, snippet }) => ({
          id,
          title,
          snippet: snippet.map(({ text }) => text).join(""),
        })),
      };
    },
  }),
  read_page: tool({
    description:
      "Returns the text of a page. A long page comes in parts. A link to another page looks like [Title](page:ID).",
    inputSchema: readPageTool.input,
    execute: async ({ pageId, from }): Promise<z.output<typeof readPageTool.output> | string> => {
      if (!z.uuid().safeParse(pageId).success) {
        return NOT_FOUND;
      }
      try {
        const page = await readPage(runtime, { id: userId }, { workspaceId, pageId });
        const { id, title, lastEdit, body } = page;
        return { id, title, lastEdit, ...partOf(body, from) };
      } catch (error) {
        if (error instanceof Error && isProblem(error)) {
          return NOT_FOUND;
        }
        throw error;
      }
    },
  }),
});
