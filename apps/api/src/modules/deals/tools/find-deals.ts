import {
  SEARCH_LIMIT,
  dealHasWords,
  dealsInOrder,
  renewalOf,
  sumOfDeals,
  todayIn,
} from "@company/shared";
import type { z } from "zod";
import { noCustomerCalled } from "../../customers/by-name.rules.ts";
import { filterOfLabels } from "../../issues/filter-by-name.rules.ts";
import { allIssues } from "../../issues/list.service.ts";
import { fieldCalled, filtersCalled } from "../../sales-fields/by-name.rules.ts";
import { describeFields } from "../../sales-fields/sales-fields.text.ts";
import type { Reading } from "../../tools/tool.ts";
import { ownersCalled, stagesCalled } from "../by-name.service.ts";
import type { findDealsTool } from "../deals.schemas.ts";
import { aboutDeals } from "../deals.service.ts";
import { dealForModel } from "../deals.text.ts";

/** The same filter, order and sum as on the screen. It comes before the limit. */
export function findDeals(
  { reader, inRecords }: Reading,
  { words = "", order = "closes", ...given }: z.output<typeof findDealsTool.input>,
): Promise<z.output<typeof findDealsTool.output> | string> {
  return inRecords(async (entry) => {
    const { records, workspace } = entry;
    const deals = await records.deals.live();
    const { me, owner } = await ownersCalled(entry, reader, deals, given.owner ?? []);
    if (typeof owner === "string") {
      return owner;
    }
    const stages = await records.stages.all();
    const stage = stagesCalled(stages, given.stage ?? []);
    if (typeof stage === "string") {
      return stage;
    }
    const label = filterOfLabels(given.label ?? [], await records.labels.all());
    if (typeof label === "string") {
      return label;
    }
    const company = (given.customer ?? []).map((id) => id.trim().toLowerCase());
    const known = new Set((await records.companies.live()).map(({ id }) => id));
    const unknown = company.find((id) => !known.has(id));
    if (unknown !== undefined) {
      return noCustomerCalled(unknown, "company");
    }
    const { source = [], closes = [], closed = [], lostReason = [] } = given;
    const { followUp = [], renewal = [] } = given;
    const state = renewal.length > 0 ? ["won" as const] : (given.state ?? []);
    const today = todayIn(workspace.timeZone, new Date());
    const about = await aboutDeals(entry, await allIssues(records));
    const { own, currency, followUps } = about;
    const fields = filtersCalled(own, "deal", given.fields ?? []);
    if (typeof fields === "string") {
      return fields;
    }
    const field =
      given.orderField === undefined ? null : fieldCalled(own, "deal", given.orderField);
    if (typeof field === "string") {
      return field;
    }
    const found = dealsInOrder(
      deals,
      [
        {
          state,
          owner,
          stage: stage.map(({ id }) => id),
          company,
          source,
          label,
          closes,
          closed,
          lostReason,
          followUp,
          fields,
        },
      ],
      field ?? order,
      { me, today, followUps },
    ).filter((deal) => {
      const when = renewalOf(deal, today);
      const isWanted = renewal.length === 0 || (when !== null && renewal.includes(when));
      return isWanted && dealHasWords(deal, words, own);
    });
    const { once, monthly } = sumOfDeals(found);
    return {
      total: found.length,
      sum: { once: once / 100, monthly: monthly / 100, currency },
      stages: stages.map(({ name }) => name),
      ownFields: describeFields(own),
      deals: found.slice(0, SEARCH_LIMIT).map((deal) => dealForModel(deal, about)),
    };
  });
}
