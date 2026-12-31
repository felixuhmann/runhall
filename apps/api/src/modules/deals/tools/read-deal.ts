import type { z } from "zod";
import { partOf } from "../../../platform/text-part.ts";
import { allIssues } from "../../issues/list.service.ts";
import { newestOf, toldOf } from "../../sales-activity/sales-activity.text.ts";
import { describeFields } from "../../sales-fields/sales-fields.text.ts";
import { reads } from "../../tools/tool.ts";
import { dealWith } from "../by-name.service.ts";
import { readDealTool } from "../deals.schemas.ts";
import { aboutDeals, activityOfDeal } from "../deals.service.ts";
import { dealForModel, inOneLine, inWords } from "../deals.text.ts";

export const readDeal = reads({
  setting: {
    title: "Read deals",
    about: "Opens a deal with its description, contacts, pages, links and activity.",
  },
  description:
    "Returns a deal: its customer, state, which is open, won or lost, the stage it is or was in, owner, what it is worth once and each month, the day it should close, the day it was won or lost and why it was lost, the days from which and until which it runs, its project, the deal it renews and the one that renews it, source, who sent it, labels, own fields, its open follow-ups, the one due first at the beginning, its description as text, the contacts who take part, pages and links, and its activity, the newest first: what happened to it, and the comments, calls, meetings and emails that people and agents wrote down, with their id. lastContact is the newest call, meeting or email. id comes from find_deals or read_customer. A long description and much activity come in parts. Never write to a contact with doNotContact. Open a page with read_page and a follow-up, which is an issue, with read_issue. create_issue with deal adds one. Pages that you cannot open are left out.",
  input: readDealTool.input,
  run: ({ inRecords }, { id: given, from, olderActivity }) =>
    inRecords(async (entry): Promise<z.output<typeof readDealTool.output> | string> => {
      const { records, workspace } = entry;
      const row = await dealWith(records, given);
      if (typeof row === "string") {
        return row;
      }
      const about = await aboutDeals(entry, await allIssues(records));
      const activity = (await activityOfDeal(records, row.id)).flatMap((it) =>
        toldOf(it, (change) => inOneLine(inWords(change, about.currency))),
      );
      return {
        ...dealForModel(row, about),
        ownFields: describeFields(about.own),
        ...partOf(row.description, from),
        contacts: (await records.contacts.ofDeal(row.id)).map(
          ({ id, name, role, company, emails, doNotContact }) => ({
            id,
            name,
            role,
            company,
            emails,
            doNotContact,
          }),
        ),
        links: (await records.deals.links(row.id)).map(({ id, title, ...to }) =>
          to.kind === "page" ? { id, title, pageId: to.pageId } : { id, title, url: to.url },
        ),
        ...newestOf(activity, workspace.timeZone, olderActivity),
      };
    }),
});
