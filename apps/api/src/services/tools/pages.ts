import { searchInput } from "@company/shared";
import { z } from "zod";
import { transcript } from "../../domain/compaction.ts";
import {
  connectedResult,
  NOT_FOUND,
  partOf,
  readPageTool,
  readStepTool,
  searchPagesTool,
} from "../../domain/lookup.ts";
import { paired } from "../../domain/run.ts";
import { enterAs } from "../gate.ts";
import { readPageWithRelations, searchPages } from "../pages.ts";
import { isProblem } from "../problem.ts";
import { reads } from "./tool.ts";

/**
 * Reads as the person of the thread or as its public agent, with the access they have at the moment
 * of each call. Who asked in a thread of a public agent changes nothing.
 */
export const pageTools = {
  search_pages: reads({
    offered: () => true,
    setting: { title: "Search pages", about: "Finds pages by the words in them." },
    description:
      "Finds pages whose title or text contains every word of the query, or any of several with or between them. Best match first. It matches words and their English forms, not meaning.",
    input: searchPagesTool.input,
    run: async (
      { runtime, reader, job: { workspaceId } },
      input,
    ): Promise<z.output<typeof searchPagesTool.output>> => {
      const { data } = searchInput.safeParse(input);
      const pages = data ? await searchPages(runtime, reader, workspaceId, data.query) : [];
      return {
        pages: pages.map(({ id, title, snippet }) => ({
          id,
          title,
          snippet: snippet.map(({ text }) => text).join(""),
        })),
      };
    },
  }),
  read_page: reads({
    offered: () => true,
    setting: { title: "Read pages", about: "Opens the pages it has access to." },
    description:
      "Returns the text of a page, who can open it, the parent page it stands below and the related pages its text links to. A long page comes in parts. A link to another page looks like [Title](page:ID), or <page:ID> without its title.",
    input: readPageTool.input,
    run: async (
      { runtime, reader, job: { workspaceId } },
      { pageId, from },
    ): Promise<z.output<typeof readPageTool.output> | string> => {
      if (!z.uuid().safeParse(pageId).success) {
        return NOT_FOUND;
      }
      try {
        const page = await readPageWithRelations(runtime, reader, { workspaceId, pageId });
        const { id, title, lastEdit, parent, related, readers, body } = page;
        return { id, title, lastEdit, parent, related, readers, ...partOf(body, from) };
      } catch (error) {
        if (isProblem(error)) {
          return NOT_FOUND;
        }
        throw error;
      }
    },
  }),
  read_step: reads({
    offered: () => true,
    setting: null,
    description:
      "Returns an earlier step of this conversation as it was, by its number. Use it when a summary has replaced the step and you need its exact words. Give toolCallId for the saved reply from a connected tool.",
    input: readStepTool.input,
    run: async (
      { runtime, reader, job: { workspaceId, conversationId } },
      { step, from, toolCallId },
    ) => {
      return enterAs(runtime.database, workspaceId, reader, async ({ records: { runs } }) => {
        const event = await runs.event(conversationId, step);
        if (event?.kind !== "step") {
          return "There is no step with this number.";
        }
        const results = await runs.resultsOf(conversationId, step);
        if (toolCallId !== undefined) {
          for (const result of results) {
            if (result.toolCallId === toolCallId && "output" in result) {
              const reply = connectedResult.safeParse(result.output).data;
              if (reply) {
                return partOf(reply.text, from);
              }
            }
          }
          return "No connected tool reply has that ID in this step.";
        }
        const messages = paired(event.content.messages, results);
        return partOf(
          transcript(messages.map((message) => ({ ...message, position: step }))),
          from,
        );
      });
    },
  }),
};
