import {
  dealSourceName,
  describeDealClash,
  formatMoney,
  formatValue,
  lostReasonName,
  sawOf,
} from "@company/shared";
import type {
  ChangeDealInput,
  CloseDealInput,
  Currency,
  Deal,
  DealActivity,
  Winning,
} from "@company/shared";
import {
  NOT_SAVED,
  changedBy,
  describeCommon,
  describeText,
  fieldGone,
  gone,
  lastChange,
  nameOfCustomer,
  ownerLeft,
} from "@/features/customers/model/changes";
import { explain } from "@/lib/api/explain";
import { clashIn, codeOf } from "@/lib/api/refusal";
import { formatDay } from "@/lib/format/time";

/** How much of the way to its end a won deal has left, such as “26 days” or “3 days ago”. */
export function describeEnd(endsOn: string, today: string): string {
  const days = Math.round((Date.parse(endsOn) - Date.parse(today)) / 86_400_000);
  const count = Math.abs(days) === 1 ? "1 day" : `${Math.abs(days)} days`;
  if (days === 0) {
    return "today";
  }
  return days < 0 ? `${count} ago` : count;
}

type Line<Kind extends DealActivity["kind"]> = Extract<DealActivity, { kind: Kind }>;

const describeWon = (line: Line<"won">, currency: Currency) =>
  [
    `won it on ${formatDay(line.on, true)}`,
    ...(line.once || line.monthly ? [`for ${formatValue(line, currency)}`] : []),
    ...(line.project ? [`with the project ${line.project.name}`] : []),
  ].join(" ");

function describeProject({ from, to }: Line<"project">) {
  if (!to) {
    return `removed the project ${from?.name ?? ""}`;
  }
  return from
    ? `changed the project from ${from.name} to ${to.name}`
    : `linked the project ${to.name}`;
}

export function describeDealActivity(line: DealActivity, currency: Currency): string {
  const who = line.by.name;
  switch (line.kind) {
    case "description":
      return `${who} changed the description`;
    case "company":
      return `${who} changed the customer from ${nameOfCustomer(line.from, "company")} to ${nameOfCustomer(line.to, "company")}`;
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
      return `${who} ${describeWon(line, currency)}`;
    case "lost":
      return `${who} lost it on ${formatDay(line.on, true)}: ${lostReasonName[line.reason]}${line.note === null ? "" : `, “${line.note}”`}`;
    case "reopened":
      return `${who} opened it again`;
    case "project":
      return `${who} ${describeProject(line)}`;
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
        ? `${who} noted that ${nameOfCustomer(line.to, "contact")} sent it`
        : `${who} removed ${nameOfCustomer(line.from, "contact")} as who sent it`;
    case "mainContact":
      return line.to
        ? `${who} made ${nameOfCustomer(line.to, "contact")} the main contact`
        : `${who} removed ${nameOfCustomer(line.from, "contact")} as the main contact`;
    case "contact":
      return `${who} ${line.added ? "added" : "removed"} the contact ${nameOfCustomer(line.contact, "contact")}`;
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
