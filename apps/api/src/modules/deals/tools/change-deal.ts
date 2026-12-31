import { randomUUID } from "node:crypto";
import {
  NO_OWNER,
  SEARCH_LIMIT,
  changeDealInput,
  createDealInput,
  currency as currencies,
  dealHasWords,
  dealSource,
  dealSourceName,
  dealsInOrder,
  describeDealClash,
  followUpsIn,
  formatMoney,
  formatValue,
  issueKey,
  lostReasonName,
  renewalOf,
  sumOfDeals,
  todayIn,
  uuid,
} from "@company/shared";
import type {
  ChangeDealInput,
  Currency,
  DealStage,
  DealLooker,
  DealSummary,
  IssueSummary,
  SalesField,
} from "@company/shared";
import { z } from "zod";
import type { Signer } from "../../../database/actors.ts";
import type { Reader } from "../../../database/database.ts";
import { enterAs } from "../../../database/gate.ts";
import type { Entry } from "../../../database/gate.ts";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import type { Problem } from "../../../platform/problem.ts";
import { applyEdits, explainRefusal } from "../../../platform/text-edits.ts";
import { partOf } from "../../../platform/text-part.ts";
import type { ChangedCustomer } from "../../customers/customers.text.ts";
import {
  filterOfLabels,
  filterOfPeople,
  labelsCalled,
  listOf,
  noCustomerCalled,
  noProjectCalled,
  noneCalled,
} from "../../issues/filter-by-name.rules.ts";
import { allIssues } from "../../issues/issues.service.ts";
import { problemsIn } from "../../pages/agent-pages.service.ts";
import { memberCalled } from "../../runs/tools/ask-person.ts";
import { newestOf, toldOf } from "../../sales-activity/sales-activity.text.ts";
import {
  FIND_FIELDS,
  OWN_FIELDS,
  SET_FIELDS,
  describeFields,
  describeValues,
  fieldCalled,
  fieldInWords,
  filtersCalled,
  givenValues,
  namedIds,
  valueInWords,
  valuesCalled,
} from "../../sales-fields/by-name.rules.ts";
import type { NamedValue } from "../../sales-fields/by-name.rules.ts";
import { LINKED_ALREADY, linkFields } from "../../tools/links.ts";
import { NOT_FOUND } from "../../tools/results.text.ts";
import { prepared, reads, writes } from "../../tools/tool.ts";
import type { Approvable, Call, Outcome, RunContext } from "../../tools/tool.ts";
import { addRenewal, renewalInput } from "../closing.service.ts";
import { customersOf, toDealChange } from "../deals.schemas.ts";
import type { DealChange, DealRow } from "../deals.schemas.ts";
import { activityOfDeal, addDeal, planDealChange, saveDealChange } from "../deals.service.ts";
import type { DealPlan } from "../deals.service.ts";
import { findDealsTool, readDealTool, toHundredths } from "../deals.text.ts";

export const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });
export const refused = (why: string) => `${why} Nothing was saved.`;
export const saved = (output: ChangedCustomer): Outcome => ({ output, isDone: true });
interface Field {
  name: string;
  value: string;
}

export const PERIODS =
  "month, last_month, quarter, last_quarter, year, last_year, twelve_months, which ends with this month, or two days such as 2026-03-01..2026-03-31";
const inCurrency = (hundredths: number | null) => (hundredths === null ? null : hundredths / 100);
/** What a deal alone does not say. */
interface AboutDeals {
  currency: Currency;
  /** The fields of deals. */
  own: Array<SalesField>;
  followUps: DealLooker["followUps"];
  /** Of the keys of issues. */
  prefix: string;
}
export async function aboutDeals(
  { records, workspace }: Pick<Entry, "records" | "workspace">,
  issues: Array<IssueSummary>,
): Promise<AboutDeals> {
  return {
    currency: currencies.parse(workspace.currency),
    own: (await records.fields.all()).filter(({ kind }) => kind === "deal"),
    followUps: followUpsIn(issues),
    prefix: workspace.issuePrefix,
  };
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

/** The stage with this name, or why it is not there. */
export const stageCalled = (stages: Array<DealStage>, name: string): DealStage | string =>
  stages.find((it) => it.name.toLowerCase() === name.trim().toLowerCase()) ??
  noneCalled(
    name,
    ["stage", "stages"],
    stages.map((it) => it.name),
  );
export function stagesCalled(
  stages: Array<DealStage>,
  names: Array<string>,
): Array<DealStage> | string {
  const found: Array<DealStage> = [];
  for (const name of names) {
    const stage = stageCalled(stages, name);
    if (typeof stage === "string") {
      return stage;
    }
    found.push(stage);
  }
  return found;
}

/**
 * Who `me` is for a reader, and the owners with these names, or why one is not there. Whoever has
 * left still owns what they won or lost.
 */
export async function ownersCalled(
  { records }: Pick<Entry, "records">,
  reader: Reader,
  deals: Array<DealSummary>,
  names: Array<string>,
) {
  const me = "userId" in reader ? reader.userId : reader.privateTo;
  const members = (await records.members()).map(({ userId, user }) => ({
    userId,
    name: user.name,
  }));
  const people = new Map(members.map((it) => [it.userId, it]));
  for (const { owner } of deals) {
    if (owner && !people.has(owner.userId)) {
      people.set(owner.userId, owner);
    }
  }
  return { me, owner: filterOfPeople(names, [...people.values()], me) };
}

/** The same filter, order and sum as on the screen. It comes before the limit. */
function findDeals(
  { runtime, reader, job: { workspaceId } }: RunContext,
  { words = "", order = "closes", ...given }: z.output<typeof findDealsTool.input>,
): Promise<z.output<typeof findDealsTool.output> | string> {
  return enterAs(runtime.database, workspaceId, reader, async (entry) => {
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

/** The deal with this ID, or why there is none. */
export async function dealWith(
  { deals }: WorkspaceRecords,
  given: string,
): Promise<DealRow | string> {
  const { data: id } = uuid.safeParse(given.trim());
  const row = id && (await deals.find(id));
  return row && !row.trashedAt ? row : noCustomerCalled(given, "deal");
}
/** Why one of these is no company or contact that a deal can name. */
export async function customerMissing(
  { companies, contacts }: WorkspaceRecords,
  wanted: { company?: string | undefined; contacts: Array<string> },
): Promise<string | null> {
  const missing = async (kind: "company" | "contact", given: string) => {
    const { data: id } = uuid.safeParse(given.trim());
    const row = id && (await (kind === "company" ? companies : contacts).find(id));
    return row && !row.trashedAt ? null : noCustomerCalled(given, kind);
  };
  const why = wanted.company === undefined ? null : await missing("company", wanted.company);
  if (why) {
    return why;
  }
  for (const id of wanted.contacts) {
    const none = await missing("contact", id);
    if (none) {
      return none;
    }
  }
  return null;
}

const NONE = "None";
const money = (amount: number | null, currency: Currency) =>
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

const text = z.string().nullable();
const amount = z.number().nullable();
const names = z.array(z.string());
const link = z.object({ url: z.string(), title: z.string() });
const properties = {
  owner: text.optional(),
  once: amount.optional(),
  monthly: amount.optional(),
  closesOn: text.optional(),
  source: dealSource.nullable().optional(),
  sentBy: text.optional(),
  fields: givenValues.optional(),
};
const createInput = z.object({
  renews: z.string().optional(),
  name: z.string().optional(),
  customer: z.string().optional(),
  stage: z.string().optional(),
  description: z.string().optional(),
  ...properties,
  contacts: names.optional(),
  labels: names.optional(),
});
const changeInput = z.object({
  id: z.string(),
  name: z.string().optional(),
  customer: z.string().optional(),
  stage: z.string().optional(),
  ...properties,
  startsOn: text.optional(),
  endsOn: text.optional(),
  project: text.optional(),
  willRenew: z.boolean().optional(),
  mainContact: text.optional(),
  addContacts: names.optional(),
  removeContacts: names.optional(),
  addLabels: names.optional(),
  removeLabels: names.optional(),
  addPages: names.optional(),
  addLinks: z.array(link).optional(),
  removeLinks: names.optional(),
  edits: z.array(z.object({ old: z.string(), new: z.string() })).optional(),
});

const ENDS_FIRST = "It cannot end before it starts.";
export const NO_CENTS = "Amounts have at most two decimals.";
export const isAmount = (value: number | null | undefined) =>
  !value || Math.abs(value * 100 - toHundredths(value)) < 1e-4;
export const hundredths = (value: number | null) => (value === null ? null : toHundredths(value));

/** What a renewal takes from the deal that it carries on, or why there is none to make. */
async function renewing(records: WorkspaceRecords, given: string) {
  const old = await dealWith(records, given);
  if (typeof old === "string") {
    return old;
  }
  if (old.renewal) {
    return `“${old.renewal.name}” renews “${old.name}” already. Its ID is ${old.renewal.id}.`;
  }
  if (old.state !== "won" || old.endsOn === null) {
    return "Only a won deal with an end can be renewed. change_deal sets endsOn.";
  }
  return { old, ...(await renewalInput(records, old, randomUUID())) };
}

async function planNew(
  call: Call,
  given: z.output<typeof createInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const renewal = given.renews === undefined ? null : await renewing(records, given.renews);
  if (typeof renewal === "string") {
    return refused(renewal);
  }
  const base = renewal?.input;
  const customer = given.customer ?? base?.companyId;
  if (customer === undefined) {
    return refused("Name the customer.");
  }
  if (base && customer.trim() !== base.companyId) {
    return refused("A renewal has the customer of the deal that it renews.");
  }
  const { contacts = base?.contactIds ?? [], sentBy = null } = given;
  const once = given.once === undefined ? inCurrency(base?.once ?? null) : given.once;
  const monthly = given.monthly === undefined ? inCurrency(base?.monthly ?? null) : given.monthly;
  const called = given.owner ? await memberCalled(call, given.owner) : null;
  if (typeof called === "string") {
    return refused(called);
  }
  const kept = given.owner === undefined && base?.ownerId ? (renewal?.old.owner ?? null) : null;
  const owner = called ?? kept;
  const stages = await records.stages.all();
  const stage = given.stage === undefined ? stages[0] : stageCalled(stages, given.stage);
  if (stage === undefined || typeof stage === "string") {
    return refused(stage ?? NOT_FOUND);
  }
  const labels = labelsCalled(await records.labels.all(), given.labels ?? []);
  if (typeof labels === "string") {
    return refused(labels);
  }
  const wanted = { company: customer, contacts: sentBy ? [...contacts, sentBy] : contacts };
  const missing = await customerMissing(records, wanted);
  if (missing) {
    return refused(missing);
  }
  if (!isAmount(once) || !isAmount(monthly)) {
    return refused(NO_CENTS);
  }
  const values = valuesCalled(await records.fields.all(), "deal", given.fields ?? []);
  if (typeof values === "string") {
    return refused(values);
  }
  const { data, error } = createDealInput.safeParse({
    id: base?.id ?? randomUUID(),
    name: given.name ?? base?.name ?? "",
    description: given.description ?? "",
    companyId: customer.trim(),
    stageId: stage.id,
    ownerId: owner?.userId ?? null,
    once: hundredths(once),
    monthly: hundredths(monthly),
    closesOn: given.closesOn === undefined ? (base?.closesOn ?? null) : given.closesOn,
    source: given.source === undefined ? (base?.source ?? null) : given.source,
    sentById: sentBy?.trim() ?? null,
    contactIds: contacts.map((id) => id.trim()),
    labelIds: labels.map(({ id }) => id),
  });
  if (error) {
    return refused(problemsIn(error));
  }
  const currency = currencies.parse((await records.workspace())?.currency);
  const contactCalled = async (id: string) => (await records.contacts.find(id))?.name;
  const people = await Promise.all(data.contactIds.map(contactCalled));
  const company = (await records.companies.find(data.companyId))?.name;
  const fields: Array<[string, string | null | undefined]> = [
    ["Renews", renewal?.old.name],
    ["Customer", company],
    ["Project", renewal?.old.project?.name],
    ["Stage", stage.name],
    ["Owner", owner?.name ?? NO_OWNER],
    ["Once", money(data.once, currency)],
    ["Monthly", money(data.monthly, currency)],
    ["Closes", data.closesOn],
    ["Source", data.source && dealSourceName[data.source]],
    ["Sent by", data.sentById && (await contactCalled(data.sentById))],
    ["Contacts", listOf(people.flatMap((name) => name ?? []))],
    ["Labels", listOf(labels.map(({ name }) => name))],
    ...values.map((it): [string, string | null] => [it.field.name, valueInWords(it)]),
    ["Description", data.description],
    ["Readers", "Everyone in the workspace"],
  ];
  return {
    title: `Create the deal “${data.name}”`,
    content: {
      kind: "fields",
      fields: fields.flatMap(([name, value]) => (value ? [{ name, value }] : [])),
    },
    plan: {
      ids: [
        data.stageId,
        ...(owner ? [owner.userId] : []),
        ...data.labelIds,
        ...values.flatMap(namedIds),
      ],
    },
    run: async () => {
      const by = signerOf(call);
      await (renewal
        ? addRenewal(records, by, renewal.old, { input: data, startsOn: renewal.startsOn })
        : addDeal(records, by, data));
      for (const { field, value } of values) {
        await records.fields.set(data.id, field, value);
      }
      const { id, name } = data;
      return saved({
        text: `Created the deal “${name}” for “${company ?? data.companyId}” in ${stage.name}.`,
        customer: { kind: "deal", id, name },
      });
    },
  };
}

const set = (property: ChangeDealInput["property"], from: unknown, to: unknown) =>
  to === undefined ? [] : [{ property, from, to }];
const trimmed = (id: string | null | undefined) => id?.trim() ?? id;
/** Everything that the agent wants, one change each, with the values of now as what it saw. */
function changesOf(
  row: DealRow,
  given: z.output<typeof changeInput>,
  named: {
    ownerId: string | null;
    stage: DealStage | null;
    added: Array<{ id: string }>;
    removed: Array<{ id: string }>;
    values: Array<NamedValue>;
    description: string;
  },
): Array<unknown> {
  const { name, customer, once, monthly, closesOn, source, sentBy, mainContact } = given;
  const starts = set("startsOn", row.startsOn, given.startsOn);
  const ends = set("endsOn", row.endsOn, given.endsOn);
  const isLater = given.endsOn === null || (given.endsOn ?? "") > (row.endsOn ?? "~");
  return [
    ...set("name", row.name, name),
    ...set("company", row.company.id, trimmed(customer)),
    ...set("stage", row.stage.id, named.stage?.id),
    ...(given.owner === undefined ? [] : set("owner", row.owner?.userId ?? null, named.ownerId)),
    ...(once === undefined ? [] : set("once", row.once, hundredths(once))),
    ...(monthly === undefined ? [] : set("monthly", row.monthly, hundredths(monthly))),
    ...set("closesOn", row.closesOn, closesOn),
    // The end first where it moves on, so that it never comes before the start on the way.
    ...(isLater ? [ends, starts] : [starts, ends]).flat(),
    ...set("project", row.project?.id ?? null, trimmed(given.project)),
    ...set("willRenew", row.willRenew, given.willRenew),
    ...set("source", row.source, source),
    ...set("sentBy", row.sentBy?.id ?? null, trimmed(sentBy)),
    ...[
      ...(given.addContacts ?? []).map((id) => ({ contactId: id.trim(), isOn: true })),
      ...(given.removeContacts ?? []).map((id) => ({ contactId: id.trim(), isOn: false })),
    ].map((contact) => ({ property: "contact", ...contact })),
    ...set("mainContact", row.mainContact?.id ?? null, trimmed(mainContact)),
    ...named.added.map(({ id }) => ({ property: "label", labelId: id, isOn: true })),
    ...named.removed.map(({ id }) => ({ property: "label", labelId: id, isOn: false })),
    ...(given.addPages ?? []).map((pageId) => ({
      property: "link",
      to: { kind: "page", pageId: pageId.trim() },
    })),
    ...(given.addLinks ?? []).map((web) => ({ property: "link", to: { kind: "web", ...web } })),
    ...(given.removeLinks ?? []).map((id) => ({ property: "unlink", id: id.trim() })),
    ...named.values.map(({ field: { id }, value }) => ({
      property: "field",
      fieldId: id,
      from: row.fields[id] ?? null,
      to: value,
    })),
    ...set("description", row.description, given.edits && named.description),
  ];
}

function whyNot({ code, clash }: Problem, input: ChangeDealInput): string {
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

async function planChange(
  call: Call,
  given: z.output<typeof changeInput>,
): Promise<Approvable | string> {
  const { records } = call;
  const row = await dealWith(records, given.id);
  if (typeof row === "string") {
    return refused(row);
  }
  if (given.customer !== undefined && given.project !== undefined) {
    return refused("Change the customer and the project one after the other.");
  }
  const { edits = [], addContacts = [], sentBy, mainContact } = given;
  const edited = applyEdits(row.description, edits);
  if ("refusal" in edited) {
    const why = explainRefusal(edited.refusal, "deal");
    return refused(edited.refusal.reason === "missing" ? `${why} Read the deal again.` : why);
  }
  const owner = given.owner ? await memberCalled(call, given.owner) : null;
  if (typeof owner === "string") {
    return refused(owner);
  }
  const stage =
    given.stage === undefined ? null : stageCalled(await records.stages.all(), given.stage);
  if (typeof stage === "string") {
    return refused(stage);
  }
  const labels = await records.labels.all();
  const added = labelsCalled(labels, given.addLabels ?? []);
  const removed = labelsCalled(labels, given.removeLabels ?? []);
  if (typeof added === "string") {
    return refused(added);
  }
  if (typeof removed === "string") {
    return refused(removed);
  }
  const missing = await customerMissing(records, {
    company: given.customer,
    contacts: [...addContacts, ...[sentBy, mainContact].flatMap((id) => id ?? [])],
  });
  if (missing) {
    return refused(missing);
  }
  if (!isAmount(given.once) || !isAmount(given.monthly)) {
    return refused(NO_CENTS);
  }
  const values = valuesCalled(await records.fields.all(), "deal", given.fields ?? []);
  if (typeof values === "string") {
    return refused(values);
  }
  const { data: inputs, error } = z.array(changeDealInput).safeParse(
    changesOf(row, given, {
      ownerId: owner?.userId ?? null,
      stage,
      added,
      removed,
      values,
      description: edited.text,
    }),
  );
  if (error) {
    return refused(problemsIn(error));
  }
  const plans: Array<DealPlan> = [];
  let { startsOn, endsOn } = row;
  for (const input of inputs) {
    try {
      const plan = await planDealChange(records, { ...row, startsOn, endsOn }, input);
      if (plan) {
        plans.push(plan);
        ({ startsOn, endsOn } = { startsOn, endsOn, ...plan.values });
      }
    } catch (error_) {
      if (!isProblem(error_)) {
        throw error_;
      }
      return refused(whyNot(error_, input));
    }
  }
  if (plans.length === 0) {
    return `“${row.name}” is already so. Nothing was changed.`;
  }
  const events = plans.flatMap((plan) => plan.events);
  const customers = new Map<string, string>();
  for (const id of new Set(events.flatMap(customersOf))) {
    const known = (await records.companies.find(id)) ?? (await records.contacts.find(id));
    customers.set(id, known?.name ?? id);
  }
  const currency = currencies.parse((await records.workspace())?.currency);
  const links = await records.deals.links(row.id);
  const what = {
    person: (id: string) => (id === owner?.userId ? owner.name : (row.owner?.name ?? id)),
    customer: (id: string) => customers.get(id) ?? null,
  };
  const fields = [
    ...events.flatMap((event) =>
      event.kind === "description" ? [] : inWords(toDealChange(event, what), currency),
    ),
    ...plans.flatMap(({ part }) =>
      part?.property === "link" || part?.property === "unlink" ? linkFields(part, links) : [],
    ),
  ];
  const isText = events.some(({ kind }) => kind === "description");
  const said = [
    ...fields.map((field) => `${field.name.toLowerCase()} ${field.value}`),
    ...(isText ? ["description"] : []),
  ];
  return {
    title: `Change the deal “${row.name}”`,
    content: isText
      ? { kind: "changes", fields, text: "Description", edits, skillIds: [] }
      : { kind: "fields", fields },
    // The call names everything else by its ID.
    plan: {
      ids: [...(stage ? [stage] : []), ...added, ...removed]
        .map(({ id }) => id)
        .concat(
          given.owner === undefined ? [] : [owner, row.owner].flatMap((it) => it?.userId ?? []),
          values.flatMap(namedIds),
        ),
    },
    run: async () => {
      for (const plan of plans) {
        await saveDealChange(records, signerOf(call), plan);
      }
      return saved({
        text: `Changed the deal “${row.name}”: ${said.join(", ")}.`,
        customer: {
          kind: "deal",
          id: row.id,
          name: plans.find(({ values }) => values.name)?.values.name ?? row.name,
        },
      });
    },
  };
}

/** Everyone in a workspace can see and change its deals, and so can every agent. */
export const dealTools = {
  find_deals: reads({
    setting: {
      title: "Find deals",
      about:
        "Finds deals by words, state, stage, renewal, owner, customer, source, label, closing day, when and why they ended, follow-up and own fields.",
    },
    description: `Finds deals, what the team wants to sell and to whom. total says how many there are, sum what all of them are worth together, once and each month, and at most 20 come. So for a question such as how much is in Negotiation, give the filter and take sum. stages are all stages there are, from the first to the last. words must all be somewhere in one: its name, customer, stage, contact, whoever sent it, labels or own fields. Everything else is a filter: a deal has to fit one value of each that you give. state is open, won or lost. Without it only open deals come, unless you give closed or lostReason. renewal is due for won deals with a monthly value that end within 60 days or did already, or later, and only won deals nobody renewed yet, or whose renewal is still open, come then. owner has names of people, me for the one person you work for, or none. stage has names of stages. customer has IDs of companies from find_customers. source is referral, existing_customer, inbound, outreach, event, other or none. label has names of labels, or none. closes, the day someone expects, is overdue, month for this month, earlier for the months before it, two days such as 2027-02-01..2027-02-28, or none. closed, the day it was won or lost, is ${PERIODS}. lostReason is price, timing, competitor, no_need, no_answer or other. followUps are the open issues on a deal, the next thing to do first, and followUp is overdue, or none for deals without an open one. order is closes with the next day first, followUp with the one due first, value with the most in the first year first, or name. ${OWN_FIELDS} ${FIND_FIELDS}`,
    input: findDealsTool.input,
    run: findDeals,
  }),
  read_deal: reads({
    setting: {
      title: "Read deals",
      about: "Opens a deal with its description, contacts, pages, links and activity.",
    },
    description:
      "Returns a deal: its customer, state, which is open, won or lost, the stage it is or was in, owner, what it is worth once and each month, the day it should close, the day it was won or lost and why it was lost, the days from which and until which it runs, its project, the deal it renews and the one that renews it, source, who sent it, labels, own fields, its open follow-ups, the one due first at the beginning, its description as text, the contacts who take part, pages and links, and its activity, the newest first: what happened to it, and the comments, calls, meetings and emails that people and agents wrote down, with their id. lastContact is the newest call, meeting or email. id comes from find_deals or read_customer. A long description and much activity come in parts. Never write to a contact with doNotContact. Open a page with read_page and a follow-up, which is an issue, with read_issue. create_issue with deal adds one. Pages that you cannot open are left out.",
    input: readDealTool.input,
    run: ({ runtime, reader, job: { workspaceId } }, { id: given, from, olderActivity }) =>
      enterAs(
        runtime.database,
        workspaceId,
        reader,
        async (entry): Promise<z.output<typeof readDealTool.output> | string> => {
          const { records, workspace } = entry;
          const row = await dealWith(records, given);
          if (typeof row === "string") {
            return row;
          }
          const about = await aboutDeals(entry, await allIssues(records));
          const activity = (await activityOfDeal(records, row.id)).flatMap((it) =>
            toldOf(it, (change) => inOneLine(inWords(change, about.currency))),
          );
          return {
            ...dealForModel(row, about),
            ownFields: describeFields(about.own),
            ...partOf(row.description, from),
            contacts: (await records.contacts.ofDeal(row.id)).map(
              ({ id, name, role, company, emails, doNotContact }) => ({
                id,
                name,
                role,
                company,
                emails,
                doNotContact,
              }),
            ),
            links: (await records.deals.links(row.id)).map(({ id, title, ...to }) =>
              to.kind === "page" ? { id, title, pageId: to.pageId } : { id, title, url: to.url },
            ),
            ...newestOf(activity, workspace.timeZone, olderActivity),
          };
        },
      ),
  }),
  create_deal: writes({
    setting: { title: "Create deals", about: "Adds a deal under its own name." },
    description: `Creates a deal under your name. Everyone in the workspace and every agent can read it, also when you work in an Only me thread, so leave out what only the person you work for should know. Look with find_deals first, so that nothing is there twice. customer is the ID of a company from find_customers. create_customer makes a new one. stage is the name of a stage, and the first one unless you say otherwise. owner is the name of a member. once and monthly are amounts in the currency of the workspace, such as 24000 and 1800.5. Leave out what nobody has said yet. closesOn is the day it should close, such as 2027-01-29. sentBy is the ID of the contact who sent it, and then source is mostly referral. contacts are IDs of who takes part, the main one first. labels are names of labels that exist. description is Markdown. renews is the ID of a won deal that ends, and starts its renewal: customer, contacts, owner, values and project come from that deal, so give only what is different. A deal has one renewal. ${SET_FIELDS}`,
    input: createInput,
    // Nobody deletes the stage or the customer, and nobody leaves while they become the owner.
    exclusive: () => true,
    ...prepared(planNew),
  }),
  change_deal: writes({
    setting: {
      title: "Change deals",
      about: "Changes a deal, also its stage, value, contacts and links.",
    },
    description: `Changes a deal for everyone, under your name. Read it first, and give only what should change. stage is the name of a stage. owner is the name of a member. once and monthly are amounts in the currency of the workspace, such as 24000 and 1800.5, closesOn a day such as 2027-01-29, sentBy the ID of a contact, and customer the ID of a company. startsOn and endsOn are the days from which and until which what was sold runs. project is the ID of a project of the same customer, or of one without a customer, which then gets it. willRenew false says that nobody will renew the deal. Only close_deal wins, loses or reopens a deal, and one that is won or lost has no other stage. null clears any of these but stage, customer and willRenew. addContacts and removeContacts have IDs of contacts, and mainContact is one ID, who then takes part too. addLabels and removeLabels are names of labels that exist. addPages has IDs of pages, addLinks web addresses with a title, and removeLinks the IDs of links from read_deal. edits change passages of the description: old is copied exactly from read_deal and must occur once, an empty old adds new as a line at the end, and an empty new removes old. ${SET_FIELDS} Everything in one call is saved together or not at all. Everyone in the workspace sees the change, also when you work in an Only me thread.`,
    input: changeInput,
    exclusive: () => true,
    ...prepared(planChange),
  }),
};
