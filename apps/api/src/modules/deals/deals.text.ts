import {
  NO_FOLLOW_UP,
  NO_LABEL,
  NO_OWNER,
  NO_VALUE,
  closesInWords,
  customerName,
  dealSourceName,
  dealStateName,
  followUpName,
  formatValue,
  lostReasonName,
  periodInWords,
  renewalWhenName,
  describeDealClash,
  formatMoney,
  issueKey,
} from "@company/shared";
import type {
  Currency,
  Lookup,
  ChangeDealInput,
  DealLooker,
  DealSummary,
  SalesField,
} from "@company/shared";
import type { z } from "zod";
import type { Problem } from "../../platform/problem.ts";
import { noProjectCalled } from "../projects/projects.text.ts";
import { activityInWords } from "../sales-activity/sales-activity.text.ts";
import {
  filtersInWords,
  valuesLine,
  describeValues,
  fieldInWords,
} from "../sales-fields/sales-fields.text.ts";
import { isNone, said, LINKED_ALREADY, NOT_FOUND } from "../tools/wording.text.ts";
import type { DealChange, FoundDeal } from "./deals.schemas.ts";
import { findDealsTool, readDealTool } from "./deals.schemas.ts";

const filterInWords = (
  {
    state = [],
    renewal = [],
    owner = [],
    stage = [],
    customer = [],
    source = [],
    label = [],
    closes = [],
    closed = [],
    lostReason: reasons = [],
    followUp = [],
    fields = [],
  }: z.infer<typeof findDealsTool.input>,
  found: Array<FoundDeal>,
) => [
  ...state.map((value) => dealStateName[value]),
  ...renewal.map((value) => renewalWhenName[value]),
  ...said(owner, { me: "Me", none: NO_OWNER }),
  ...stage.map((name) => name.trim()),
  ...customer.map(
    (id) => found.find((deal) => deal.customer.id === id)?.customer.name ?? "A customer",
  ),
  ...source.map((value) => (value === "none" ? "No source" : dealSourceName[value])),
  ...said(label, { none: NO_LABEL }),
  ...closes.map((value) => `${isNone(value) ? "" : "Closes: "}${closesInWords(value)}`),
  ...closed.map((value) => `Closed: ${periodInWords(value)}`),
  ...reasons.map((value) => lostReasonName[value]),
  ...followUp.map((value) => (isNone(value) ? NO_FOLLOW_UP : `Follow-up: ${followUpName[value]}`)),
  ...filtersInWords(fields),
];

export function dealLookup(toolName: string, input: unknown, output?: unknown): Lookup | null {
  if (toolName === "find_deals") {
    const { data: call } = findDealsTool.input.safeParse(input);
    const { data: result } = findDealsTool.output.safeParse(output);
    return call
      ? {
          kind: "customers",
          of: "deal",
          query: call.words ?? null,
          filter: filterInWords(call, result?.deals ?? []),
          found: result?.total ?? null,
        }
      : null;
  }
  return toolName === "read_deal" && readDealTool.input.safeParse(input).success
    ? {
        kind: "customer",
        of: "deal",
        customer: customerName.safeParse(output).data ?? null,
        isDone: output !== undefined,
      }
    : null;
}

export const toHundredths = (value: number) => Math.round(value * 100);
const inHundredths = (value: number | null) => (value === null ? null : toHundredths(value));
export const valueOf = (value: { once: number | null; monthly: number | null }, of: Currency) =>
  formatValue({ once: inHundredths(value.once), monthly: inHundredths(value.monthly) }, of);

const stands = ({ state, stage }: FoundDeal) => (state === "open" ? stage : dealStateName[state]);

export const dealLine = (deal: FoundDeal, escaped: (text: string) => string) =>
  [
    `- **${escaped(deal.name.replaceAll(/\s+/gu, " "))}**`,
    ...[deal.customer.name, stands(deal), valueOf(deal, deal.currency), deal.owner].flatMap(
      (part) => (part ? [escaped(part)] : []),
    ),
  ].join(" · ");

export function dealsInWords(
  output: unknown,
  how: Record<"escaped" | "oneLine", (text: string) => string>,
): string | null {
  const { escaped } = how;
  const { data: found } = findDealsTool.output.safeParse(output);
  if (found) {
    const { deals, total, sum } = found;
    if (total === 0) {
      return "It found none.";
    }
    const value = valueOf(sum, sum.currency);
    const more = total > deals.length ? [`The first ${deals.length} of ${total}.`] : [];
    return [
      deals.map((deal) => dealLine(deal, escaped)).join("\n"),
      [...more, ...(value === NO_VALUE ? [] : [`Together ${value}.`])].join(" "),
    ]
      .filter((part) => part !== "")
      .join("\n\n");
  }
  const { data: deal } = readDealTool.output.safeParse(output);
  if (!deal) {
    return null;
  }
  return [
    dealLine(deal, escaped).slice(2),
    valuesLine(deal.fields)
      .map((value) => escaped(value))
      .join(" · "),
    deal.text,
    deal.followUps
      .map(({ key, title, due }) =>
        [`- ${key} ${escaped(title)}`, ...(due ? [due] : [])].join(" · "),
      )
      .join("\n"),
    [
      ...deal.contacts.map(({ name, role }) =>
        [`- **${escaped(name)}**`, ...(role ? [escaped(role)] : [])].join(" · "),
      ),
      ...deal.links.map((link) =>
        "url" in link ? `- [${escaped(link.title)}](${link.url})` : `- <page:${link.pageId}>`,
      ),
    ].join("\n"),
    activityInWords(deal.activity, how),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

interface Field {
  name: string;
  value: string;
}

export const PERIODS =
  "month, last_month, quarter, last_quarter, year, last_year, twelve_months, which ends with this month, or two days such as 2026-03-01..2026-03-31";
export const inCurrency = (hundredths: number | null) =>
  hundredths === null ? null : hundredths / 100;
/** What a deal alone does not say. */
export interface AboutDeals {
  currency: Currency;
  /** The fields of deals. */
  own: Array<SalesField>;
  followUps: DealLooker["followUps"];
  /** Of the keys of issues. */
  prefix: string;
}
export const dealForModel = (
  deal: DealSummary,
  { currency, own, followUps, prefix }: AboutDeals,
) => ({
  kind: "deal" as const,
  id: deal.id,
  name: deal.name,
  customer: deal.company,
  stage: deal.stage.name,
  owner: deal.owner?.name ?? null,
  once: inCurrency(deal.once),
  monthly: inCurrency(deal.monthly),
  currency,
  closesOn: deal.closesOn,
  state: deal.state,
  closedOn: deal.closedOn,
  lostReason: deal.lostReason,
  lostNote: deal.lostNote,
  startsOn: deal.startsOn,
  endsOn: deal.endsOn,
  project: deal.project,
  renews: deal.renews,
  renewal: deal.renewal,
  willRenew: deal.willRenew,
  addedOn: deal.addedOn,
  source: deal.source,
  sentBy: deal.sentBy,
  mainContact: deal.mainContact,
  labels: deal.labels.map(({ name }) => name),
  lastContact: deal.lastContact,
  fields: describeValues(deal.fields, own),
  followUps: (followUps.get(deal.id) ?? []).map(({ number, title, status, assignee, dueOn }) => ({
    key: issueKey(prefix, number),
    title,
    status,
    assignee: assignee?.name ?? null,
    due: dueOn,
  })),
});

const NONE = "None";
export const money = (amount: number | null, currency: Currency) =>
  amount === null ? null : formatMoney(amount, currency);
const line = (name: string, from: string | null, to: string | null): Field => ({
  name,
  value: `${from ?? NONE} → ${to ?? NONE}`,
});
/** What happened to a deal, as a card and its activity say it. */
export function inWords(change: DealChange, currency: Currency): Field {
  const NAMES = {
    name: "Name",
    stage: "Stage",
    closesOn: "Closes",
    startsOn: "Starts",
    endsOn: "Ends",
    company: "Customer",
    sentBy: "Sent by",
    mainContact: "Main contact",
    once: "Once",
    monthly: "Monthly",
  };
  const gone = "Someone deleted";
  switch (change.kind) {
    case "name":
    case "stage":
    case "closesOn":
    case "startsOn":
    case "endsOn":
      return line(NAMES[change.kind], change.from, change.to);
    case "project":
      return line("Project", change.from?.name ?? null, change.to?.name ?? null);
    case "won":
      return {
        name: "Won",
        value: [
          `on ${change.on}`,
          formatValue(change, currency),
          ...(change.project ? [`with the project “${change.project.name}”`] : []),
        ].join(", "),
      };
    case "lost":
      return {
        name: "Lost",
        value: [
          `on ${change.on}`,
          lostReasonName[change.reason],
          ...(change.note ? [change.note] : []),
        ].join(", "),
      };
    case "reopened":
      return { name: "Deal", value: "reopened" };
    case "renewal":
      return { name: "Renewal", value: `started as “${change.deal.name}”` };
    case "willRenew":
      return { name: "Renewal", value: change.to ? "expected again" : "not expected any more" };
    case "company":
    case "sentBy":
    case "mainContact":
      return line(
        NAMES[change.kind],
        change.from && (change.from.name ?? gone),
        change.to && (change.to.name ?? gone),
      );
    case "owner":
      return line("Owner", change.from?.name ?? null, change.to?.name ?? null);
    case "once":
    case "monthly":
      return line(NAMES[change.kind], money(change.from, currency), money(change.to, currency));
    case "source":
      return line(
        "Source",
        change.from && dealSourceName[change.from],
        change.to && dealSourceName[change.to],
      );
    case "contact":
      return {
        name: change.added ? "Adds the contact" : "Removes the contact",
        value: change.contact.name ?? gone,
      };
    case "label":
      return {
        name: change.added ? "Adds the label" : "Removes the label",
        value: change.label.name,
      };
    case "field": {
      const said = (value: typeof change.from) => (value === null ? null : fieldInWords(value));
      return line(change.field.name, said(change.from), said(change.to));
    }
    case "owner_left":
      return { name: "Owner", value: `${change.who.name} left the workspace` };
    case "description":
      return { name: "Description", value: "changed" };
    case "created":
      return { name: "Deal", value: "created" };
    case "imported":
      return { name: "Deal", value: `imported from ${change.file}` };
    case "trashed":
      return { name: "Deal", value: "moved to Trash" };
    case "restored":
      return { name: "Deal", value: "restored" };
  }
}

export const inOneLine = ({ name, value }: Field) => `${name} ${value}`;

const ENDS_FIRST = "It cannot end before it starts.";

export function whyNot({ code, clash }: Problem, input: ChangeDealInput): string {
  if (code === "deal_closed") {
    return "It is won or lost, so it has no other stage. close_deal reopens it.";
  }
  if (clash) {
    return describeDealClash(clash);
  }
  switch (input.property) {
    case "project":
      return noProjectCalled(input.to ?? "");
    case "startsOn":
    case "endsOn":
      return ENDS_FIRST;
    case "link":
      return input.to.kind === "web" ? LINKED_ALREADY : NOT_FOUND;
    default:
      return NOT_FOUND;
  }
}
