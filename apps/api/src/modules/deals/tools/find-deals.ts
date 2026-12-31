import {
  SEARCH_LIMIT,
  dealHasWords,
  dealsInOrder,
  renewalOf,
  sumOfDeals,
  todayIn,
} from "@company/shared";
import type { CustomerName, DealFilter, DealStage, SalesField } from "@company/shared";
import type { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { customerWith } from "../../customers/by-name.service.ts";
import { filterOfLabels } from "../../issues/filter-by-name.rules.ts";
import { allIssues } from "../../issues/list.service.ts";
import { fieldCalled, filtersCalled } from "../../sales-fields/by-name.rules.ts";
import { FIND_FIELDS, OWN_FIELDS, describeFields } from "../../sales-fields/sales-fields.text.ts";
import { reads } from "../../tools/tool.ts";
import type { Reading } from "../../tools/tool.ts";
import { ownersCalled, stagesCalled } from "../by-name.service.ts";
import { findDealsTool } from "../deals.schemas.ts";
import { aboutDeals } from "../deals.service.ts";
import { PERIODS, dealForModel } from "../deals.text.ts";

type Given = z.output<typeof findDealsTool.input>;

/** The filter of people with the IDs of what the call names, or why something is not there. */
async function filterOf(
  records: WorkspaceRecords,
  given: Given,
  stages: Array<DealStage>,
  own: Array<SalesField>,
): Promise<{ filter: Omit<DealFilter, "owner">; customers: Array<string> } | string> {
  const stage = stagesCalled(stages, given.stage ?? []);
  if (typeof stage === "string") {
    return stage;
  }
  const label = filterOfLabels(given.label ?? [], await records.labels.all());
  if (typeof label === "string") {
    return label;
  }
  const companies: Array<CustomerName> = [];
  for (const id of given.customer ?? []) {
    const row = await customerWith(records, "company", id);
    if (typeof row === "string") {
      return row;
    }
    companies.push(row);
  }
  const fields = filtersCalled(own, "deal", given.fields ?? []);
  if (typeof fields === "string") {
    return fields;
  }
  const { state = [], renewal = [], source = [], closes = [], closed = [] } = given;
  const { lostReason = [], followUp = [] } = given;
  const filter: Omit<DealFilter, "owner"> = {
    state: renewal.length > 0 ? ["won"] : state,
    stage: stage.map(({ id }) => id),
    company: companies.map(({ id }) => id),
    source,
    label,
    closes,
    closed,
    lostReason,
    followUp,
    fields,
  };
  return { filter, customers: companies.map(({ name }) => name) };
}

/** The same filter, order and sum as on the screen. It comes before the limit. */
function find(
  { reader, inRecords }: Reading,
  given: Given,
): Promise<z.output<typeof findDealsTool.output> | string> {
  return inRecords(async (entry) => {
    const { records, workspace } = entry;
    const { words = "", order = "closes", renewal = [], orderField } = given;
    const deals = await records.deals.live();
    const { me, owner } = await ownersCalled(entry, reader, deals, given.owner ?? []);
    if (typeof owner === "string") {
      return owner;
    }
    const stages = await records.stages.all();
    const about = await aboutDeals(entry, await allIssues(records));
    const { own, currency, followUps } = about;
    const wanted = await filterOf(records, given, stages, own);
    if (typeof wanted === "string") {
      return wanted;
    }
    const field = orderField === undefined ? null : fieldCalled(own, "deal", orderField);
    if (typeof field === "string") {
      return field;
    }
    const today = todayIn(workspace.timeZone, new Date());
    const looker = { me, today, followUps };
    const found = dealsInOrder(deals, [{ ...wanted.filter, owner }], field ?? order, looker).filter(
      (deal) => {
        const when = renewalOf(deal, today);
        const isWanted = renewal.length === 0 || (when !== null && renewal.includes(when));
        return isWanted && dealHasWords(deal, words, own);
      },
    );
    const { once, monthly } = sumOfDeals(found);
    return {
      total: found.length,
      sum: { once: once / 100, monthly: monthly / 100, currency },
      stages: stages.map(({ name }) => name),
      ofCustomers: wanted.customers.slice(0, SEARCH_LIMIT),
      ownFields: describeFields(own),
      deals: found.slice(0, SEARCH_LIMIT).map((deal) => dealForModel(deal, about)),
    };
  });
}

export const findDeals = reads({
  setting: {
    title: "Find deals",
    about:
      "Finds deals by words, state, stage, renewal, owner, customer, source, label, closing day, when and why they ended, follow-up and own fields.",
  },
  description: `Finds deals, what the team wants to sell and to whom. total says how many there are, sum what all of them are worth together, once and each month, and at most 20 come. So for a question such as how much is in Negotiation, give the filter and take sum. stages are all stages there are, from the first to the last. words must all be somewhere in one: its name, customer, stage, contact, whoever sent it, labels or own fields. Everything else is a filter: a deal has to fit one value of each that you give. state is open, won or lost. Without it only open deals come, unless you give closed or lostReason. renewal is due for won deals with a monthly value that end within 60 days or did already, or later, and only won deals nobody renewed yet, or whose renewal is still open, come then. owner has names of people, me for the one person you work for, or none. stage has names of stages. customer has IDs of companies from find_customers. source is referral, existing_customer, inbound, outreach, event, other or none. label has names of labels, or none. closes, the day someone expects, is overdue, month for this month, earlier for the months before it, two days such as 2027-02-01..2027-02-28, or none. closed, the day it was won or lost, is ${PERIODS}. lostReason is price, timing, competitor, no_need, no_answer or other. followUps are the open issues on a deal, the next thing to do first, and followUp is overdue, or none for deals without an open one. order is closes with the next day first, followUp with the one due first, value with the most in the first year first, or name. ${OWN_FIELDS} ${FIND_FIELDS}`,
  input: findDealsTool.input,
  run: find,
});
