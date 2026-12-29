import { z } from "zod";
import { amount, closing } from "./closing-contracts.ts";
import {
  currency,
  customerName,
  day,
  oneLine,
  pageTextInput,
  uuid as id,
  workPerson,
} from "./contracts.ts";
import type { Currency } from "./contracts.ts";
import { contactSummary } from "./customer-contracts.ts";
import { label } from "./issue-contracts.ts";
import { linkTarget, workLink } from "./link-contracts.ts";
import { dealLine, dealSource, followed, lastContact } from "./sales-activity-contracts.ts";
import { changeFieldInput, changeFieldSettings, fieldValues } from "./sales-field-contracts.ts";

/** Those of a new workspace, from left to right. */
export const FIRST_STAGES = ["Lead", "Qualified", "Proposal", "Negotiation"];
const stageName = oneLine("Enter a name.")
  .max(40, "Use 40 characters or fewer.")
  .refine(
    (name) => !["won", "lost"].includes(name.toLowerCase()),
    "Won and Lost are the ends of every deal. Choose another name.",
  );
/** A step of an open deal. */
export const dealStage = z.object({ id, name: z.string() });
export type DealStage = z.infer<typeof dealStage>;

const name = oneLine("Enter a name.");
const description = pageTextInput.shape.body;
const owner = id.nullable();
const closesOn = day.nullable();
const source = dealSource.nullable();
/** The client picks the ID, so that repeating the request makes no second one. */
export const createDealInput = z.object({
  id,
  name,
  /** Markdown. */
  description,
  companyId: id,
  stageId: id,
  ownerId: owner,
  once: amount,
  monthly: amount,
  closesOn,
  source,
  sentById: id.nullable(),
  /** The first one is the main contact. */
  contactIds: z.array(id),
  labelIds: z.array(id),
});
export type CreateDealInput = z.infer<typeof createDealInput>;

/** `from` is the value the person saw. */
export const changeDealInput = z.discriminatedUnion("property", [
  z.object({ property: z.literal("name"), from: name, to: name }),
  z.object({ property: z.literal("description"), from: description, to: description }),
  z.object({ property: z.literal("company"), from: id, to: id }),
  z.object({ property: z.literal("stage"), from: id, to: id }),
  z.object({ property: z.literal("owner"), from: owner, to: owner }),
  z.object({ property: z.literal("once"), from: amount, to: amount }),
  z.object({ property: z.literal("monthly"), from: amount, to: amount }),
  z.object({ property: z.literal("closesOn"), from: closesOn, to: closesOn }),
  z.object({ property: z.literal("startsOn"), from: day.nullable(), to: day.nullable() }),
  z.object({ property: z.literal("endsOn"), from: day.nullable(), to: day.nullable() }),
  z.object({ property: z.literal("project"), from: id.nullable(), to: id.nullable() }),
  z.object({ property: z.literal("willRenew"), from: z.boolean(), to: z.boolean() }),
  z.object({ property: z.literal("source"), from: source, to: source }),
  z.object({ property: z.literal("sentBy"), from: id.nullable(), to: id.nullable() }),
  z.object({ property: z.literal("mainContact"), from: id.nullable(), to: id.nullable() }),
  /** Say only what should be, so doing it twice changes nothing the second time. */
  z.object({ property: z.literal("contact"), contactId: id, isOn: z.boolean() }),
  z.object({ property: z.literal("label"), labelId: id, isOn: z.boolean() }),
  z.object({ property: z.literal("link"), to: linkTarget }),
  z.object({ property: z.literal("unlink"), id }),
  changeFieldInput,
]);
export type ChangeDealInput = z.infer<typeof changeDealInput>;

export const dealSummary = customerName.extend({
  company: customerName,
  stage: dealStage,
  owner: workPerson.nullable(),
  once: z.int().nullable(),
  monthly: z.int().nullable(),
  closesOn: day.nullable(),
  ...closing,
  source,
  sentBy: customerName.nullable(),
  mainContact: customerName.nullable(),
  /** By name. */
  labels: z.array(label),
  lastContact: lastContact.nullable(),
  fields: fieldValues,
});
export type DealSummary = z.infer<typeof dealSummary>;
export const dealList = z.object({
  /** From left to right. */
  stages: z.array(dealStage),
  /** Without those in Trash, by name. */
  deals: z.array(dealSummary),
});
export type DealList = z.infer<typeof dealList>;

export const deal = dealSummary.extend({
  description: z.string(),
  /** Whoever takes part, by name. */
  contacts: z.array(contactSummary),
  /** Without pages that the caller cannot open. */
  links: z.array(workLink),
  /** The oldest first. A call, meeting or email stands at its day. */
  activity: z.array(dealLine),
  ...followed,
});
export type Deal = z.infer<typeof deal>;

/** `from` is what the person saw. */
export const changeSalesSettingsInput = z.discriminatedUnion("change", [
  z.object({ change: z.literal("currency"), from: currency, to: currency }),
  /** The client picks the ID. The stage comes last. */
  z.object({ change: z.literal("addStage"), id, name: stageName }),
  z.object({ change: z.literal("renameStage"), id, from: z.string(), to: stageName }),
  /** All of them, from left to right. */
  z.object({ change: z.literal("orderStages"), from: z.array(id), to: z.array(id) }),
  /** `to` is the stage that gets its deals. Null when it has none. */
  z.object({ change: z.literal("deleteStage"), id, to: id.nullable() }),
  ...changeFieldSettings,
]);
export type ChangeSalesSettingsInput = z.infer<typeof changeSalesSettingsInput>;

export const NO_VALUE = "No value yet";
/** Such as €1,800, or €1,800.50 when it is not whole. */
export const formatMoney = (hundredths: number, of: Currency): string =>
  new Intl.NumberFormat("en", {
    style: "currency",
    currency: of,
    trailingZeroDisplay: "stripIfInteger",
  }).format(hundredths / 100);
/** Such as €24,000 + €1,800 a month. */
export const formatValue = (
  { once, monthly }: { once: number | null; monthly: number | null },
  of: Currency,
): string =>
  [once ? formatMoney(once, of) : null, monthly ? `${formatMoney(monthly, of)} a month` : null]
    .filter((part) => part !== null)
    .join(" + ") || NO_VALUE;
