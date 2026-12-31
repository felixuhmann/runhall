import { searchInput } from "@company/shared";
import type { z } from "zod";
import { searchSales } from "../../customers/search.service.ts";
import { searchRoutines } from "../../routines/search.service.ts";
import { wantedBy } from "../../search/passages.service.ts";
import { PASSAGE_LENGTH } from "../../search/snippet.rules.ts";
import type { Snippet } from "../../search/snippet.rules.ts";
import { reads } from "../../tools/tool.ts";
import { searchPagesTool } from "../pages.schemas.ts";
import { searchPages as pagesWith } from "../pages.service.ts";

/** Of companies, contacts and deals together, beside the pages. */
const SALES_LIMIT = 10;
const ROUTINES_LIMIT = 5;
const textOf = (snippet: Snippet) => snippet.map(({ text }) => text).join("");

/**
 * Reads as the person of the thread or as its public agent, with the access they have at the moment
 * of each call. Who asked in a thread of a public agent changes nothing.
 */
export const searchPages = reads({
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
      pagesWith(runtime, reader, workspaceId, wanted, PASSAGE_LENGTH),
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
});
