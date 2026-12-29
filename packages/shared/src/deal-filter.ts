import { z } from "zod";
import { dealState } from "./closing-contracts.ts";
import { uuid as id } from "./contracts.ts";
import { fits, isOwned, ownerFilter } from "./customer-filter.ts";
import type { DealStage, DealSummary } from "./deal-contracts.ts";
import type { IssueSummary } from "./issue-contracts.ts";
import { isLate } from "./issue-filter.ts";
import type { Looker } from "./issue-filter.ts";
import { dealSource } from "./sales-activity-contracts.ts";
import type { SalesField } from "./sales-field-contracts.ts";
import { byField, fieldFilter, fieldTexts, fieldsMatch } from "./sales-field-filter.ts";
import { hasWords } from "./text.ts";

const NONE = "none";

/** Values of one field are alternatives, and all fields have to fit. An empty field allows everything. */
export const dealFilter = z.object({
  /** Won and lost ones only show when a filter names them. */
  state: z.array(dealState),
  /** `me` is whoever looks. */
  owner: ownerFilter,
  stage: z.array(id),
  company: z.array(id),
  source: z.array(z.union([dealSource, z.literal(NONE)])),
  label: z.array(z.union([z.literal(NONE), id])),
  closes: z.array(z.enum(["overdue", "month", NONE])),
  /** About the open one that is due first. */
  followUp: z.array(z.enum(["overdue", NONE])),
  fields: z.array(fieldFilter),
});
export type DealFilter = z.infer<typeof dealFilter>;
export const noDealFilter: DealFilter = {
  state: [],
  owner: [],
  stage: [],
  company: [],
  source: [],
  label: [],
  closes: [],
  followUp: [],
  fields: [],
};
export const closesName: Record<DealFilter["closes"][number], string> = {
  overdue: "Overdue",
  month: "This month",
  none: "No closing day",
};
export const NO_FOLLOW_UP = "No follow-up";
export const followUpName: Record<DealFilter["followUp"][number], string> = {
  overdue: "Overdue",
  none: NO_FOLLOW_UP,
};

export const dealOrder = z.enum(["closes", "followUp", "value", "name"]);
export type DealOrder = z.infer<typeof dealOrder>;

/** Whoever looks, when, and the open follow-ups of each deal, as `followUpsIn` gives them. */
export interface DealLooker extends Pick<Looker, "me" | "today"> {
  followUps: ReadonlyMap<string, ReadonlyArray<IssueSummary>>;
}

const closes = (
  day: string | null,
  when: DealFilter["closes"][number],
  { today }: Pick<Looker, "today">,
) =>
  when === NONE
    ? day === null
    : day !== null && (when === "overdue" ? day < today : day.slice(0, 7) === today.slice(0, 7));

const followsUp = (
  next: IssueSummary | undefined,
  when: DealFilter["followUp"][number],
  { today }: DealLooker,
) => (when === NONE ? !next : next !== undefined && isLate(next, today));

const matches = (
  { id: dealId, state, owner, stage, company, source, labels, closesOn, fields }: DealSummary,
  filter: DealFilter,
  looker: DealLooker,
) =>
  fits(filter.state, state) &&
  isOwned(filter.owner, owner, looker.me) &&
  fits(filter.stage, stage.id) &&
  fits(filter.company, company.id) &&
  fits(filter.source, source ?? NONE) &&
  (labels.length === 0
    ? fits(filter.label, NONE)
    : labels.some((label) => fits(filter.label, label.id))) &&
  (filter.closes.length === 0 || filter.closes.some((when) => closes(closesOn, when, looker))) &&
  (filter.followUp.length === 0 ||
    filter.followUp.some((when) => followsUp(looker.followUps.get(dealId)?.[0], when, looker))) &&
  fieldsMatch(fields, filter.fields);

/** What a deal brings in its first year. */
const firstYear = ({ once, monthly }: DealSummary) => (once ?? 0) + 12 * (monthly ?? 0);
const compareTexts = (one: string, other: string) => (one < other ? -1 : one > other ? 1 : 0);
/** No day sorts after every day, and no follow-up after one without a day. */
const dayOfNext = (next: IssueSummary | undefined) => (next ? (next.dueOn ?? "~") : "~~");
const ORDERS: Record<
  DealOrder,
  (one: DealSummary, other: DealSummary, followUps: DealLooker["followUps"]) => number
> = {
  // Open ones by the day someone expects, and after them the others, the newest first.
  closes: (one, other) =>
    one.closedOn === null && other.closedOn === null
      ? compareTexts(one.closesOn ?? "~", other.closesOn ?? "~")
      : compareTexts(other.closedOn ?? "~", one.closedOn ?? "~"),
  followUp: (one, other, followUps) =>
    compareTexts(dayOfNext(followUps.get(one.id)?.[0]), dayOfNext(followUps.get(other.id)?.[0])),
  value: (one, other) => firstYear(other) - firstYear(one),
  name: () => 0,
};
const alphabet = new Intl.Collator("en");

/** The deals that fit all filters, in their order, which can be that of a field. */
export const dealsInOrder = (
  deals: Array<DealSummary>,
  filters: Array<DealFilter>,
  order: DealOrder | SalesField,
  looker: DealLooker,
): Array<DealSummary> => {
  const compare = typeof order === "string" ? ORDERS[order] : byField(order);
  const isOnlyOpen = filters.every(({ state }) => state.length === 0);
  return deals
    .filter((deal) => !isOnlyOpen || deal.state === "open")
    .filter((deal) => filters.every((filter) => matches(deal, filter, looker)))
    .toSorted(
      (one, other) =>
        compare(one, other, looker.followUps) ||
        alphabet.compare(one.name, other.name) ||
        (one.id < other.id ? -1 : 1),
    );
};

export interface StageOfDeals {
  stage: DealStage;
  deals: Array<DealSummary>;
}
/** The columns of the board, also those without a deal, as long as the filters allow the stage. */
export const dealsByStage = (
  deals: Array<DealSummary>,
  stages: Array<DealStage>,
  filters: Array<DealFilter>,
): Array<StageOfDeals> =>
  stages.flatMap((stage) =>
    filters.every((filter) => fits(filter.stage, stage.id))
      ? { stage, deals: deals.filter((deal) => deal.stage.id === stage.id) }
      : [],
  );

/** What deals are worth together, once and each month. */
export const sumOfDeals = (deals: Array<Pick<DealSummary, "once" | "monthly">>) => ({
  once: deals.reduce((sum, { once }) => sum + (once ?? 0), 0),
  monthly: deals.reduce((sum, { monthly }) => sum + (monthly ?? 0), 0),
});

/** Whether every word is somewhere in it, also in what `own` fields say. */
export const dealHasWords = (
  { name, company, stage, sentBy, mainContact, labels, fields }: DealSummary,
  words: string,
  own: Array<SalesField>,
) =>
  hasWords(
    [
      name,
      company.name,
      stage.name,
      sentBy?.name ?? null,
      mainContact?.name ?? null,
      ...labels.map((label) => label.name),
      ...fieldTexts(fields, own),
    ],
    words,
  );
