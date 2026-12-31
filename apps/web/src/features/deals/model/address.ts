import {
  dealFilter,
  dealLayout,
  dealState,
  dealStateName,
  dealViewSettings,
  isOnlyOpen,
  noDealFilter,
} from "@company/shared";
import type {
  DealFilter,
  DealOrder,
  DealState,
  DealViewSettings,
  SavedDealView,
} from "@company/shared";
import { createLoader, createParser, createSerializer, parseAsStringLiteral } from "nuqs";
import type { inferParserType } from "nuqs";
import {
  customerPath,
  customerViewName,
  customersPath,
  views,
} from "@/features/customers/model/address";
import { fieldFilters } from "@/features/sales-fields/model/fields";
import { linked, viewAddress, viewsOf } from "@/features/views/model/views";
import { listOf } from "@/lib/address";

const { state, owner, stage, company, source, label, closes, closed, lostReason, followUp } =
  dealFilter.shape;
/** The list that is open, or the one that an open deal was found in. A default is left out. */
export const address = {
  view: parseAsStringLiteral(views).withDefault("all"),
  /** Without one it holds the open deals. */
  state: listOf(state.element),
  owner: listOf(owner.element),
  stage: listOf(stage.element),
  company: listOf(company.element),
  source: listOf(source.element),
  label: listOf(label.element),
  closes: listOf(closes.element),
  closed: listOf(closed.element),
  lostReason: listOf(lostReason.element),
  followUp: listOf(followUp.element),
  fields: fieldFilters,
  /** One of `dealOrder`, or the ID of a field. */
  order: createParser({
    parse: (text) => dealViewSettings.shape.order.safeParse(text).data ?? null,
    serialize: String,
  }).withDefault("closes"),
  layout: parseAsStringLiteral(dealLayout.options).withDefault("board"),
  ...viewAddress,
};
export type DealAddress = inferParserType<typeof address>;
export const readDealAddress = createLoader(address);
const withAddress = createSerializer(address);
export const dealViews = viewsOf<DealAddress, SavedDealView>(readDealAddress(""), (shown) => ({
  kind: "deal",
  settings: dealViewSettings.parse(shown),
}));
export const noViews: Array<SavedDealView> = [];

export const dealsPath = (workspaceId: string, shown: Partial<DealAddress> = {}) =>
  withAddress(customersPath(workspaceId, "deal"), linked(shown));
export const dealPath = (workspaceId: string, id: string, shown: Partial<DealAddress> = {}) =>
  withAddress(customerPath(workspaceId, { kind: "deal", id }), linked(shown));

/** The board shows the way of open deals, so a list with others is a table. */
export const isBoardOf = (shown: Pick<DealAddress, "layout" | "state" | "closed" | "lostReason">) =>
  shown.layout === "board" && isOnlyOpen(shown);
/** The lists of the panel that hold deals of one kind. */
export const endedView = ({ state: [first, ...others] }: Pick<DealAddress, "state">) =>
  first === undefined || first === "open" || others.length > 0 ? null : first;
/** Someone who changes a view that is gone keeps their list, but not its name. */
export function dealListName(
  shown: Pick<DealAddress, "view" | "state" | "saved">,
  savedView?: SavedDealView,
) {
  if (shown.saved !== null) {
    return savedView?.name ?? "Saved view";
  }
  const ended = endedView(shown);
  return ended && shown.view === "all"
    ? `${dealStateName[ended]} deals`
    : customerViewName.deal[shown.view];
}
export const ALL_STATES: Array<DealState> = dealState.options;

export const dealOrderName: Record<DealOrder, string> = {
  closes: "Closing day",
  followUp: "Follow-up",
  value: "Value",
  name: "Name",
};

/** What a saved view began from narrows it like a filter, and goes like one. */
export const hasDealScope = ({ saved, view }: DealAddress) => saved !== null && view === "mine";
export const hasDealFilter = (shown: DealAddress) =>
  hasDealScope(shown) || dealFilter.keyof().options.some((field) => shown[field].length > 0);
export const withoutDealFilters = ({ saved }: DealAddress): Partial<DealAddress> =>
  saved === null ? noDealFilter : { ...noDealFilter, view: "all" };
/** That of the view, and those someone chose. */
export const dealFiltersOf = (shown: DealViewSettings): Array<DealFilter> => [
  shown.view === "mine" ? { ...noDealFilter, owner: ["me"] } : noDealFilter,
  dealFilter.parse(shown),
];
