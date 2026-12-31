import { z } from "zod";
import { fits, isOwned, ownerFilter } from "../customers/filter.ts";
import { isLate } from "../issues/filter.ts";
import type { Looker } from "../issues/filter.ts";
import type { IssueSummary } from "../issues/issue.ts";
import { dayRange, daysOf, isWithinDays, period, periodInWords } from "../period.ts";
import { id } from "../primitives.ts";
import { dealSource } from "../sales-activity/activity.ts";
import type { SalesField } from "../sales-fields/field.ts";
import { byField, fieldFilter, fieldTexts, fieldsMatch } from "../sales-fields/filter.ts";
import { hasWords } from "../text.ts";
import { savedViewOf } from "../threads/conversation.ts";
import { dealState, lostReason } from "./closing.ts";
import { dealStage, dealSummary } from "./deal.ts";
import type { DealStage, DealSummary } from "./deal.ts";

const NONE = "none";

const closesWhen = z.enum(["overdue", "earlier", "month", NONE]);
/**
 * Values of one field are alternatives, and all fields have to fit. An empty field allows everything.
 * It is stored, so a change to it needs a migration of `saved_view.settings`.
 */
export const dealFilter = z.object({
  /** Won and lost ones only show when a filter names them, or asks how they ended. */
  state: z.array(dealState),
  /** `me` is whoever looks. */
  owner: ownerFilter,
  stage: z.array(id),
  company: z.array(id),
  source: z.array(z.union([dealSource, z.literal(NONE)])),
  label: z.array(z.union([z.literal(NONE), id])),
  /** The day someone expects, or once expected. */
  closes: z.array(z.union([closesWhen, dayRange])),
  /** When it was won or lost. */
  closed: z.array(period),
  lostReason: z.array(lostReason),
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
  closed: [],
  lostReason: [],
  followUp: [],
  fields: [],
};
const closesName: Record<z.infer<typeof closesWhen>, string> = {
  overdue: "Overdue",
  earlier: "Before this month",
  month: "This month",
  none: "No closing day",
};
export const closesChoices = closesWhen.options;
export function closesInWords(when: DealFilter["closes"][number]): string {
  const { data: name } = closesWhen.safeParse(when);
  return name ? closesName[name] : periodInWords(when);
}
export const NO_FOLLOW_UP = "No follow-up";
export const followUpName: Record<DealFilter["followUp"][number], string> = {
  overdue: "Overdue",
  none: NO_FOLLOW_UP,
};

export const dealOrder = z.enum(["closes", "followUp", "value", "name"]);
export type DealOrder = z.infer<typeof dealOrder>;
export const dealLayout = z.enum(["table", "board"]);
export type DealLayout = z.infer<typeof dealLayout>;

/** How a view shows deals. `view` is the one it began from. It is stored, as the filter in it. */
export const dealViewSettings = dealFilter.extend({
  view: z.enum(["all", "mine"]),
  /** The other one is the ID of a field. */
  order: z.union([dealOrder, id]),
  layout: dealLayout,
});
export type DealViewSettings = z.infer<typeof dealViewSettings>;
export const savedDealView = savedViewOf("deal", dealViewSettings);
export type SavedDealView = z.infer<typeof savedDealView>;

export const dealList = z.object({
  /** From left to right. */
  stages: z.array(dealStage),
  /** Without those in Trash, by name. */
  deals: z.array(dealSummary),
  /** All of the workspace, by name. */
  views: z.array(savedDealView),
});
export type DealList = z.infer<typeof dealList>;

/** Whoever looks, when, and the open follow-ups of each deal, as `followUpsIn` gives them. */
export interface DealLooker extends Pick<Looker, "me" | "today"> {
  followUps: ReadonlyMap<string, ReadonlyArray<IssueSummary>>;
}

function isExpected(
  day: string | null,
  when: DealFilter["closes"][number],
  today: string,
): boolean {
  switch (when) {
    case NONE:
      return day === null;
    case "overdue":
      return day !== null && day < today;
    case "earlier":
      return day !== null && day < daysOf("month", today).from;
    default:
      return isWithinDays(day, daysOf(when, today));
  }
}

const followsUp = (
  next: IssueSummary | undefined,
  when: DealFilter["followUp"][number],
  { today }: DealLooker,
) => (when === NONE ? !next : next !== undefined && isLate(next, today));

const matches = (deal: DealSummary, filter: DealFilter, looker: DealLooker) => {
  const { id: dealId, state, owner, stage, company, source, labels, closesOn, fields } = deal;
  return (
    fits(filter.state, state) &&
    isOwned(filter.owner, owner, looker.me) &&
    fits(filter.stage, stage.id) &&
    fits(filter.company, company.id) &&
    fits(filter.source, source ?? NONE) &&
    (labels.length === 0
      ? fits(filter.label, NONE)
      : labels.some((label) => fits(filter.label, label.id))) &&
    (filter.closes.length === 0 ||
      filter.closes.some((when) => isExpected(closesOn, when, looker.today))) &&
    (filter.closed.length === 0 ||
      filter.closed.some((when) => isWithinDays(deal.closedOn, daysOf(when, looker.today)))) &&
    (filter.lostReason.length === 0 ||
      (deal.lostReason !== null && filter.lostReason.includes(deal.lostReason))) &&
    (filter.followUp.length === 0 ||
      filter.followUp.some((when) => followsUp(looker.followUps.get(dealId)?.[0], when, looker))) &&
    fieldsMatch(fields, filter.fields)
  );
};

/** Whether only open deals can fit, because nothing asks for others. */
export const isOnlyOpen = ({
  state,
  closed,
  lostReason: reasons,
}: Pick<DealFilter, "state" | "closed" | "lostReason">) =>
  state.every((each) => each === "open") && closed.length === 0 && reasons.length === 0;

/** What a deal brings in its first year. */
export const firstYear = ({ once, monthly }: Pick<DealSummary, "once" | "monthly">) =>
  (once ?? 0) + 12 * (monthly ?? 0);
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
  const areOpen = filters.every(isOnlyOpen);
  return deals
    .filter((deal) => !areOpen || deal.state === "open")
    .filter((deal) => filters.every((filter) => matches(deal, filter, looker)))
    .toSorted(
      (one, other) =>
        compare(one, other, looker.followUps) ||
        alphabet.compare(one.name, other.name) ||
        (one.id < other.id ? -1 : 1),
    );
};

interface StageOfDeals {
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
