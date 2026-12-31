import {
  NO_VALUE,
  dealFilter,
  dealLayout,
  dealSourceName,
  dealState,
  dealStateName,
  dealViewSettings,
  describeDealClash,
  formatMoney,
  formatValue,
  isOnlyOpen,
  lostReasonName,
  noDealFilter,
  sawOf,
  sumOfDeals,
} from "@company/shared";
import type {
  ChangeDealInput,
  CloseDealInput,
  CreateDealInput,
  Currency,
  Deal,
  DealActivity,
  DealFilter,
  DealOrder,
  DealState,
  DealSummary,
  DealViewSettings,
  SavedDealView,
  Winning,
} from "@company/shared";
import {
  createLoader,
  createParser,
  createSerializer,
  parseAsStringLiteral,
  useQueryStates,
} from "nuqs";
import type { inferParserType } from "nuqs";
import {
  NOT_SAVED,
  changedBy,
  customerPath,
  customerViewName,
  customersPath,
  describeCommon,
  describeText,
  fieldGone,
  gone,
  lastChange,
  nameOf,
  ownerLeft,
  views,
} from "@/features/customers/model/customers";
import { listOf } from "@/features/issues/model/issues";
import { fieldFilters } from "@/features/sales-fields/model/fields";
import { linked, useViews, viewAddress, viewsOf } from "@/features/views/model/views";
import { explain } from "@/lib/api/explain";
import { clashIn, codeOf } from "@/lib/api/refusal";
import { formatDay } from "@/lib/format/time";

const { state, owner, stage, company, source, label, closes, closed, lostReason, followUp } =
  dealFilter.shape;
/** The list that is open, or the one that an open deal was found in. A default is left out. */
const address = {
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
const noViews: Array<SavedDealView> = [];
/** The list that the address names, with the saved views there are. */
export function useDealAddress(saved = noViews) {
  const [written, setWritten] = useQueryStates(address);
  return useViews(dealViews, written, setWritten, saved);
}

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
  const ended = endedView(shown);
  return shown.saved !== null
    ? (savedView?.name ?? "Saved view")
    : ended && shown.view === "all"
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

export const newDeal = (
  known: Pick<CreateDealInput, "stageId" | "companyId"> & Partial<CreateDealInput>,
): CreateDealInput => ({
  id: crypto.randomUUID(),
  name: "",
  description: "",
  ownerId: null,
  once: null,
  monthly: null,
  closesOn: null,
  source: null,
  sentById: null,
  contactIds: [],
  labelIds: [],
  ...known,
});

const only = <Value extends string>([first, ...others]: Array<Value | "none">): Value | null =>
  first === undefined || first === "none" || others.length > 0 ? null : first;
/** What a deal that is added in a list starts with, so that it shows up there. */
export function dealStartIn(shown: DealAddress, userId: string) {
  const label = only(shown.label);
  const [chosen = "me", ...others] = shown.owner;
  const owner = shown.view === "mine" || others.length > 0 ? "me" : chosen;
  return {
    ownerId: owner === "none" ? null : owner === "me" ? userId : owner,
    companyId: only(shown.company),
    stageId: only(shown.stage),
    source: only(shown.source),
    labelIds: label === null ? [] : [label],
  };
}

export const NO_AMOUNT = "Enter an amount such as 1800 or 1800.50.";
const amountText = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?:\.\d{3})+)(?:[.,]\d{1,2})?$/u;
/** Hundredths from “1800”, “1.800” or “€1,800.50”. Null for nothing, and undefined for no amount. */
export function readAmount(text: string): number | null | undefined {
  const plain = text.replaceAll(/[\s'’\p{Sc}]/gu, "");
  if (plain === "") {
    return null;
  }
  if (!amountText.test(plain)) {
    return undefined;
  }
  const cents = /[.,](\d{1,2})$/u.exec(plain)?.[1] ?? "";
  const whole = cents ? plain.slice(0, -cents.length) : plain;
  return Number(whole.replaceAll(/\D/gu, "")) * 100 + Number(cents.padEnd(2, "0"));
}
/** As someone would type it. */
export const writeAmount = (hundredths: number | null) =>
  hundredths === null ? "" : (hundredths / 100).toFixed(hundredths % 100 === 0 ? 0 : 2);

/** How much of the way to its end a won deal has left, such as “26 days” or “3 days ago”. */
export function describeEnd(endsOn: string, today: string): string {
  const days = Math.round((Date.parse(endsOn) - Date.parse(today)) / 86_400_000);
  const count = Math.abs(days) === 1 ? "1 day" : `${Math.abs(days)} days`;
  return days === 0 ? "today" : days < 0 ? `${count} ago` : count;
}

/** Such as “€128,500 once and €6,150 a month in 9 deals”. */
export function sumInWords(deals: Array<DealSummary>, currency: Currency): string {
  const { once, monthly } = sumOfDeals(deals);
  const parts = [
    ...(once > 0 ? [`${formatMoney(once, currency)} once`] : []),
    ...(monthly > 0 ? [`${formatMoney(monthly, currency)} a month`] : []),
  ];
  return `${parts.join(" and ") || NO_VALUE} in ${countDeals(deals.length)}`;
}
export const countDeals = (count: number) => (count === 1 ? "1 deal" : `${count} deals`);

export function describeDealActivity(line: DealActivity, currency: Currency): string {
  const who = line.by.name;
  switch (line.kind) {
    case "description":
      return `${who} changed the description`;
    case "company":
      return `${who} changed the customer from ${nameOf(line.from, "company")} to ${nameOf(line.to, "company")}`;
    case "stage":
      return `${who} moved it from ${line.from} to ${line.to}`;
    case "once":
    case "monthly": {
      const money = (amount: number | null) => amount && formatMoney(amount, currency);
      return `${who} ${describeText(line.kind === "once" ? "value once" : "value a month", {
        from: money(line.from) || null,
        to: money(line.to) || null,
      })}`;
    }
    case "closesOn":
      return `${who} ${describeText("closing day", {
        from: line.from && formatDay(line.from, true),
        to: line.to && formatDay(line.to, true),
      })}`;
    case "startsOn":
    case "endsOn":
      return `${who} ${describeText(line.kind === "startsOn" ? "start" : "end", {
        from: line.from && formatDay(line.from, true),
        to: line.to && formatDay(line.to, true),
      })}`;
    case "won":
      return [
        `${who} won it on ${formatDay(line.on, true)}`,
        ...(line.once || line.monthly ? [`for ${formatValue(line, currency)}`] : []),
        ...(line.project ? [`with the project ${line.project.name}`] : []),
      ].join(" ");
    case "lost":
      return `${who} lost it on ${formatDay(line.on, true)}: ${lostReasonName[line.reason]}${line.note === null ? "" : `, “${line.note}”`}`;
    case "reopened":
      return `${who} opened it again`;
    case "project":
      return line.to
        ? line.from
          ? `${who} changed the project from ${line.from.name} to ${line.to.name}`
          : `${who} linked the project ${line.to.name}`
        : `${who} removed the project ${line.from?.name ?? ""}`;
    case "renewal":
      return `${who} started the renewal ${line.deal.name}`;
    case "willRenew":
      return `${who} noted that it will ${line.to ? "" : "not "}be renewed`;
    case "source":
      return `${who} ${describeText("source", {
        from: line.from && dealSourceName[line.from],
        to: line.to && dealSourceName[line.to],
      })}`;
    case "sentBy":
      return line.to
        ? `${who} noted that ${nameOf(line.to, "contact")} sent it`
        : `${who} removed ${nameOf(line.from, "contact")} as who sent it`;
    case "mainContact":
      return line.to
        ? `${who} made ${nameOf(line.to, "contact")} the main contact`
        : `${who} removed ${nameOf(line.from, "contact")} as the main contact`;
    case "contact":
      return `${who} ${line.added ? "added" : "removed"} the contact ${nameOf(line.contact, "contact")}`;
    case "label":
      return `${who} ${line.added ? "added" : "removed"} the label ${line.label.name}`;
    default:
      return describeCommon(line, "deal");
  }
}

const missing: Partial<Record<ChangeDealInput["property"], string>> = {
  owner: ownerLeft,
  field: fieldGone,
  company: `This company is no longer there. ${NOT_SAVED}`,
  stage: `This stage is no longer there. ${NOT_SAVED}`,
  sentBy: `This contact is no longer there. ${NOT_SAVED}`,
  mainContact: `This contact is no longer there. ${NOT_SAVED}`,
  contact: `This contact is no longer there. ${NOT_SAVED}`,
  label: `Someone deleted this label. ${NOT_SAVED}`,
  project: `This project is no longer there. ${NOT_SAVED}`,
  startsOn: `It cannot start after it ends. ${NOT_SAVED}`,
  endsOn: `It cannot end before it starts. ${NOT_SAVED}`,
  link: "This page is no longer there. The link was not added.",
};
/** Why a change was refused. `activity` is that of the deal as it is now. */
export function describeDealRefusal(
  error: unknown,
  input: ChangeDealInput,
  { activity }: Pick<Deal, "activity">,
  currency: Currency,
): string {
  const code = codeOf(error);
  if (code === "not_found") {
    return gone("deal");
  }
  if (code === "changed_elsewhere") {
    const line = lastChange(activity, input);
    return changedBy(line && describeDealActivity(line, currency));
  }
  const clash = clashIn(error);
  if (clash) {
    return `${describeDealClash(clash)} ${NOT_SAVED}`;
  }
  return (code === "invalid" ? missing[input.property] : undefined) ?? explain(error);
}

/** What somebody changed on a deal while someone else was about to win it. */
function describeChanges(saw: Winning["saw"], now: Deal, currency: Currency): string {
  const { projectId, ...values } = sawOf(now);
  const changed = [
    ...(["once", "monthly", "startsOn", "endsOn"] as const).filter((it) => values[it] !== saw[it]),
    ...(projectId === saw.projectId ? [] : ["project"]),
  ];
  const lines = changed.map((property) => {
    const line = lastChange(now.activity, { property });
    return line ? describeDealActivity(line, currency) : "This changed elsewhere";
  });
  // Nothing on the deal did, so it was what winning changes on its company.
  return (lines.length > 0 ? lines : [`Somebody changed the relationship of ${now.company.name}`])
    .map((line) => `${line}. `)
    .join("");
}
/** Why a deal was not won or lost. `now` is the deal when something changed before. */
export function describeClosingRefusal(
  error: unknown,
  input: CloseDealInput,
  now: Deal | null,
  currency: Currency,
): string {
  const code = codeOf(error);
  if (code === "not_found") {
    return gone("deal");
  }
  if (code === "changed_elsewhere") {
    if (now?.state === "open" && input.to === "won") {
      return `${describeChanges(input.saw, now, currency)}The deal is not won yet. Look at what stands here, then mark it as won again.`;
    }
    const line = now?.activity.findLast(
      (it): it is Extract<DealActivity, { kind: "won" | "lost" }> =>
        it.kind === "won" || it.kind === "lost",
    );
    return changedBy(line && describeDealActivity(line, currency));
  }
  const clash = clashIn(error);
  if (clash) {
    return describeDealClash(clash);
  }
  return code === "invalid" && input.to === "won"
    ? "The project or its lead is no longer there. Look at them and try again."
    : explain(error);
}
