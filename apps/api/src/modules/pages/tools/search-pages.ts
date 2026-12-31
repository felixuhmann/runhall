import { searchInput } from "@company/shared";
import { z } from "zod";
import { isProblem } from "../../../platform/problem.ts";
import { connectedResult } from "../../connections/connected-tools.text.ts";
import { searchSales } from "../../customers/search.service.ts";
import { searchRoutines } from "../../routines/search.service.ts";
import { transcript } from "../../runs/compaction.text.ts";
import { paired } from "../../runs/history.rules.ts";
import { wantedBy } from "../../search/passages.service.ts";
import type { Snippet } from "../../search/snippet.rules.ts";
import { readStepTool } from "../../threads/threads.schemas.ts";
import { partOf } from "../../tools/results.text.ts";
import { reads } from "../../tools/tool.ts";
import { NOT_FOUND } from "../../tools/wording.text.ts";
import { readPageTool, searchPagesTool } from "../pages.schemas.ts";
import { readPageWithRelations, searchPages } from "../pages.service.ts";

/** Of one that was found, for a model. */
export const PASSAGE_LENGTH = 400;
/** Of companies, contacts and deals together, beside the pages. */
const SALES_LIMIT = 10;
const ROUTINES_LIMIT = 5;
const textOf = (snippet: Snippet) => snippet.map(({ text }) => text).join("");

/**
 * Reads as the person of the thread or as its public agent, with the access they have at the moment
 * of each call. Who asked in a thread of a public agent changes nothing.
 */
export const pageTools = {
  search_pages: reads({
    setting: {
      title: "Search pages",
      about:
        "Finds pages, companies, contacts, deals and routines by their words and by what they say.",
    },
    description:
      'Finds pages by the words and the meaning of the query, the best match first, and in sales the companies, contacts and deals that fit, also by what people wrote about them in comments, calls, meetings and emails. routines are the work that agents do by themselves at certain times or when something happens, found by name and instruction. A question, a few words, a word with a typo or one of another language all work. Not every word has to be there. Use "quotes" for words that must stand together and -word to leave something out. The text is the passage that fits best. Read a page with read_page, a deal with read_deal, a company or contact with read_customer, and a routine with read_routine. Link a routine that you used as <routine:ID>, and people see its name there.',
    input: searchPagesTool.input,
    run: async (
      { runtime, reader, job: { workspaceId }, inRecords },
      input,
    ): Promise<z.output<typeof searchPagesTool.output>> => {
      // A model may ask with a whole paragraph.
      const { data } = searchInput.safeParse({ query: input.query.slice(0, 200) });
      if (!data) {
        return { pages: [], sales: [], routines: [] };
      }
      const wanted = await wantedBy(runtime, data.query);
      const [pages, sales, routines] = await Promise.all([
        searchPages(runtime, reader, workspaceId, wanted, PASSAGE_LENGTH),
        searchSales((work) => inRecords(({ records }) => work(records)), wanted, {
          limit: SALES_LIMIT,
          length: PASSAGE_LENGTH,
        }),
        inRecords(({ records }) =>
          searchRoutines(records, wanted, { limit: ROUTINES_LIMIT, length: PASSAGE_LENGTH }),
        ),
      ]);
      return {
        pages: pages.map(({ id, title, snippet }) => ({ id, title, snippet: textOf(snippet) })),
        sales: sales
          .toSorted((one, other) => other.fit - one.fit)
          .slice(0, SALES_LIMIT)
          .map(({ kind, id, name, company, snippet }) => ({
            kind,
            id,
            name,
            company: company?.name ?? null,
            snippet: textOf(snippet),
          })),
        routines: routines.map(({ id, name, agent, snippet }) => ({
          id,
          name,
          agent: agent.name,
          snippet: textOf(snippet),
        })),
      };
    },
  }),
  read_page: reads({
    setting: { title: "Read pages", about: "Opens the pages it has access to." },
    description:
      "Returns the text of a page, who can open it, the parent page it stands below, the related pages its text links to and the projects, companies and deals that link to it. A long page comes in parts. A link to another page looks like [Title](page:ID), or <page:ID> without its title.",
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
        const { id, title, lastEdit, parent, related, projects, companies, deals, readers, body } =
          page;
        return {
          id,
          title,
          lastEdit,
          parent,
          related,
          projects,
          companies,
          deals,
          readers,
          ...partOf(body, from),
        };
      } catch (error) {
        if (isProblem(error)) {
          return NOT_FOUND;
        }
        throw error;
      }
    },
  }),
  read_step: reads({
    setting: null,
    description:
      "Returns an earlier step of this conversation as it was, by its number. Use it when a summary has replaced the step and you need its exact words. Give toolCallId for the saved reply from a connected tool.",
    input: readStepTool.input,
    run: async ({ job: { conversationId }, inRecords }, { step, from, toolCallId }) => {
      return inRecords(async ({ records: { events } }) => {
        const event = await events.find(conversationId, step);
        if (event?.kind !== "step") {
          return "There is no step with this number.";
        }
        const results = await events.resultsOf(conversationId, step);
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
