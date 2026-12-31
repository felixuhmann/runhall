import {
  NO_FOLLOW_UP,
  NO_LABEL,
  NO_OWNER,
  NO_VALUE,
  PAGE_BODY_LENGTH,
  closesInWords,
  closing,
  currency,
  customerName,
  dealFilter,
  dealOrder,
  dealSource,
  dealSourceName,
  dealState,
  dealStateName,
  followUpName,
  formatValue,
  issueStatus,
  lastContact,
  lostReason,
  lostReasonName,
  periodInWords,
  renewalWhen,
  renewalWhenName,
  searchInput,
} from "@company/shared";
import type { Currency, Lookup } from "@company/shared";
import { z } from "zod";
import { isNone, said } from "../issues/filter-by-name.rules.ts";
import {
  activityInWords,
  olderActivity,
  toldActivity,
} from "../sales-activity/sales-activity.text.ts";
import {
  filtersInWords,
  givenFilters,
  ownFields,
  ownValues,
  valuesLine,
} from "../sales-fields/by-name.rules.ts";

/** Amounts are in the currency itself, such as 1800.5, because that is how a model reads them. */
const amount = z.number().nullable();
export const aDeal = customerName.extend({
  kind: z.literal("deal"),
  customer: customerName,
  stage: z.string(),
  owner: z.string().nullable(),
  once: amount,
  monthly: amount,
  currency,
  closesOn: z.string().nullable(),
  state: dealState,
  /** The day on which it was won or lost. */
  closedOn: z.string().nullable(),
  lostReason: lostReason.nullable(),
  lostNote: z.string().nullable(),
  startsOn: z.string().nullable(),
  endsOn: z.string().nullable(),
  project: customerName.nullable(),
  /** The deal that it carries on, and the one that carries it on. */
  renews: customerName.nullable(),
  renewal: closing.renewal,
  willRenew: z.boolean(),
  addedOn: z.string(),
  source: dealSource.nullable(),
  sentBy: customerName.nullable(),
  mainContact: customerName.nullable(),
  labels: z.array(z.string()),
  lastContact: lastContact.nullable(),
  fields: ownValues,
  /** The open ones, first the one that is due first. */
  followUps: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      status: issueStatus,
      assignee: z.string().nullable(),
      due: z.string().nullable(),
    }),
  ),
});
type FoundDeal = z.infer<typeof aDeal>;

export const findDealsTool = {
  /** The filter that people have, with names in place of most IDs. */
  input: z.object({
    words: searchInput.shape.query.optional(),
    state: dealFilter.shape.state.optional(),
    renewal: z.array(renewalWhen).optional(),
    owner: z.array(z.string()).optional(),
    stage: z.array(z.string()).optional(),
    customer: z.array(z.string()).optional(),
    source: dealFilter.shape.source.optional(),
    label: z.array(z.string()).optional(),
    closes: dealFilter.shape.closes.optional(),
    closed: dealFilter.shape.closed.optional(),
    lostReason: dealFilter.shape.lostReason.optional(),
    followUp: dealFilter.shape.followUp.optional(),
    fields: givenFilters.optional(),
    order: dealOrder.optional(),
    orderField: z.string().optional(),
  }),
  output: z.object({
    /** How many fit, also those that are not here. */
    total: z.int(),
    /** Of all that fit. */
    sum: z.object({ once: z.number(), monthly: z.number(), currency }),
    /** All there are, from left to right. */
    stages: z.array(z.string()),
    /** What the team wants to know about every deal. */
    ownFields,
    deals: z.array(aDeal),
  }),
};
export const readDealTool = {
  input: z.object({
    id: z.string(),
    from: z.int().min(0).max(PAGE_BODY_LENGTH).optional(),
    olderActivity,
  }),
  output: aDeal.extend({
    ownFields,
    text: z.string(),
    more: z.string().optional(),
    contacts: z.array(
      customerName.extend({
        role: z.string().nullable(),
        company: customerName.nullable(),
        emails: z.array(z.string()),
        doNotContact: z.boolean(),
      }),
    ),
    links: z.array(
      z.union([
        /** `id` is of the link. */
        z.object({ id: z.string(), title: z.string(), pageId: z.string() }),
        z.object({ id: z.string(), title: z.string(), url: z.string() }),
      ]),
    ),
    ...toldActivity,
  }),
};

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
