import { changeDealInput, uuid } from "@company/shared";
import type { ChangeDealInput } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { isProblem } from "../../../platform/problem.ts";
import { applyEdits, explainRefusal } from "../../../platform/text-edits.ts";
import { customerWith } from "../../customers/by-name.service.ts";
import { labelsCalled } from "../../issues/filter-by-name.rules.ts";
import { namedIds, valuesCalled } from "../../sales-fields/by-name.rules.ts";
import { SET_FIELDS } from "../../sales-fields/sales-fields.text.ts";
import { linkFields } from "../../tools/links.ts";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, signerOf, saved } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { problemsIn } from "../../tools/wording.text.ts";
import { toDealChange } from "../activity.rules.ts";
import { hundredths, isAmount, NO_CENTS } from "../amounts.rules.ts";
import { contactsWith, dealWith, stageCalled } from "../by-name.service.ts";
import { planDealChange, saveDealChange } from "../change.service.ts";
import type { DealPlan } from "../change.service.ts";
import { customersOf, names, properties, text } from "../deals.schemas.ts";
import type { DealRow } from "../deals.schemas.ts";
import { inWords, whyNot } from "../deals.text.ts";

const link = z.object({ url: z.string(), title: z.string() });
const input = z.object({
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

const set = (property: ChangeDealInput["property"], from: unknown, to: unknown) =>
  to === undefined ? [] : [{ property, from, to }];
type Given = z.output<typeof input>;

/** The ID of now of a contact to take off. One that is not there is off already, so it is no mistake. */
async function contactNow({ contacts }: WorkspaceRecords, given: string): Promise<string> {
  const { data: id } = uuid.safeParse(given.trim());
  return (id && (await contacts.now(id))?.id) ?? given.trim();
}

/** Whom and what the call names, or why something is not there. */
async function findNamed(call: Call, given: Given) {
  const { records } = call;
  const owner = given.owner ? await memberCalled(call, given.owner) : null;
  if (typeof owner === "string") {
    return owner;
  }
  const stage =
    given.stage === undefined ? null : stageCalled(await records.stages.all(), given.stage);
  if (typeof stage === "string") {
    return stage;
  }
  const labels = await records.labels.all();
  const added = labelsCalled(labels, given.addLabels ?? []);
  const removed = labelsCalled(labels, given.removeLabels ?? []);
  if (typeof added === "string") {
    return added;
  }
  if (typeof removed === "string") {
    return removed;
  }
  const company =
    given.customer === undefined ? null : await customerWith(records, "company", given.customer);
  if (typeof company === "string") {
    return company;
  }
  const { addContacts, sentBy, mainContact } = given;
  const contacts = await contactsWith(records, { contacts: addContacts, sentBy, mainContact });
  if (typeof contacts === "string") {
    return contacts;
  }
  if (!isAmount(given.once) || !isAmount(given.monthly)) {
    return NO_CENTS;
  }
  const removedIds: Array<string> = [];
  for (const id of given.removeContacts ?? []) {
    removedIds.push(await contactNow(records, id));
  }
  const values = valuesCalled(await records.fields.all(), "deal", given.fields ?? []);
  return typeof values === "string"
    ? values
    : { owner, stage, added, removed, company, ...contacts, removedIds, values };
}
type Named = Exclude<Awaited<ReturnType<typeof findNamed>>, string>;

/** Everything that the agent wants, one change each, with the values of now as what it saw. */
function changesOf(row: DealRow, given: Given, named: Named, description: string): Array<unknown> {
  const { name, once, monthly, closesOn, source } = given;
  const starts = set("startsOn", row.startsOn, given.startsOn);
  const ends = set("endsOn", row.endsOn, given.endsOn);
  const isLater = given.endsOn === null || (given.endsOn ?? "") > (row.endsOn ?? "~");
  return [
    ...set("name", row.name, name),
    ...set("company", row.company.id, named.company?.id),
    ...set("stage", row.stage.id, named.stage?.id),
    ...(given.owner === undefined
      ? []
      : set("owner", row.owner?.userId ?? null, named.owner?.userId ?? null)),
    ...(once === undefined ? [] : set("once", row.once, hundredths(once))),
    ...(monthly === undefined ? [] : set("monthly", row.monthly, hundredths(monthly))),
    ...set("closesOn", row.closesOn, closesOn),
    // The end first where it moves on, so that it never comes before the start on the way.
    ...(isLater ? [ends, starts] : [starts, ends]).flat(),
    ...set("project", row.project?.id ?? null, given.project?.trim() ?? given.project),
    ...set("willRenew", row.willRenew, given.willRenew),
    ...set("source", row.source, source),
    ...set("sentBy", row.sentBy?.id ?? null, named.sentById),
    ...[
      ...named.contactIds.map((contactId) => ({ contactId, isOn: true })),
      ...named.removedIds.map((contactId) => ({ contactId, isOn: false })),
    ].map((contact) => ({ property: "contact", ...contact })),
    ...set("mainContact", row.mainContact?.id ?? null, named.mainContactId),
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
    ...set("description", row.description, given.edits && description),
  ];
}

/** What each change does to the deal as those before it leave it, or why one of them cannot be. */
async function plansOf(
  records: WorkspaceRecords,
  row: DealRow,
  changes: Array<ChangeDealInput>,
): Promise<Array<DealPlan> | string> {
  const plans: Array<DealPlan> = [];
  let { startsOn, endsOn } = row;
  for (const change of changes) {
    try {
      const plan = await planDealChange(records, { ...row, startsOn, endsOn }, change);
      if (plan) {
        plans.push(plan);
        ({ startsOn, endsOn } = { startsOn, endsOn, ...plan.values });
      }
    } catch (error) {
      if (!isProblem(error)) {
        throw error;
      }
      return whyNot(error, change);
    }
  }
  return plans;
}

/** What a card says about the changes, except for the description. */
async function fieldsOf(
  records: WorkspaceRecords,
  row: DealRow,
  plans: Array<DealPlan>,
  owner: Named["owner"],
) {
  const events = plans.flatMap((plan) => plan.events);
  const customers = new Map<string, string>();
  for (const id of new Set(events.flatMap(customersOf))) {
    const known = (await records.companies.find(id)) ?? (await records.contacts.find(id));
    customers.set(id, known?.name ?? id);
  }
  const currency = await records.workspaces.currency();
  const links = await records.deals.links(row.id);
  const what = {
    person: (id: string) => (id === owner?.userId ? owner.name : (row.owner?.name ?? id)),
    customer: (id: string) => customers.get(id) ?? null,
  };
  return [
    ...events.flatMap((event) =>
      event.kind === "description" ? [] : inWords(toDealChange(event, what), currency),
    ),
    ...plans.flatMap(({ part }) =>
      part?.property === "link" || part?.property === "unlink" ? linkFields(part, links) : [],
    ),
  ];
}

async function planChange(call: Call, given: Given): Promise<Approvable | string> {
  const { records } = call;
  const row = await dealWith(records, given.id);
  if (typeof row === "string") {
    return refused(row);
  }
  if (given.customer !== undefined && given.project !== undefined) {
    return refused("Change the customer and the project one after the other.");
  }
  const { edits = [] } = given;
  const edited = applyEdits(row.description, edits);
  if ("refusal" in edited) {
    const why = explainRefusal(edited.refusal, "deal");
    return refused(edited.refusal.reason === "missing" ? `${why} Read the deal again.` : why);
  }
  const named = await findNamed(call, given);
  if (typeof named === "string") {
    return refused(named);
  }
  const { data: changes, error } = z
    .array(changeDealInput)
    .safeParse(changesOf(row, given, named, edited.text));
  if (error) {
    return refused(problemsIn(error));
  }
  const plans = await plansOf(records, row, changes);
  if (typeof plans === "string") {
    return refused(plans);
  }
  if (plans.length === 0) {
    return `“${row.name}” is already so. Nothing was changed.`;
  }
  const {
    owner,
    stage,
    added,
    removed,
    values,
    company,
    contactIds,
    sentById,
    mainContactId,
    removedIds,
  } = named;
  const fields = await fieldsOf(records, row, plans, owner);
  const isText = plans.some(({ events }) => events.some(({ kind }) => kind === "description"));
  const said = [
    ...fields.map((field) => `${field.name.toLowerCase()} ${field.value}`),
    ...(isText ? ["description"] : []),
  ];
  const owners = given.owner === undefined ? [] : [owner, row.owner];
  return {
    title: `Change the deal “${row.name}”`,
    content: isText
      ? { kind: "changes", fields, text: "Description", edits, skillIds: [] }
      : { kind: "fields", fields },
    // The other IDs of the call stay the same. A customer can be another one after a merge.
    plan: {
      ids: [
        ...[...(stage ? [stage] : []), ...added, ...removed].map(({ id }) => id),
        ...owners.flatMap((it) => it?.userId ?? []),
        ...values.flatMap(namedIds),
        ...[company?.id, ...contactIds, sentById, mainContactId, ...removedIds].flatMap(
          (id) => id ?? [],
        ),
      ],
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

/** Everyone in a workspace can change its deals, and so can every agent. */
export const changeDeal = writes({
  setting: {
    title: "Change deals",
    about: "Changes a deal, also its stage, value, contacts and links.",
  },
  description: `Changes a deal for everyone, under your name. Read it first, and give only what should change. stage is the name of a stage. owner is the name of a member. once and monthly are amounts in the currency of the workspace, such as 24000 and 1800.5, closesOn a day such as 2027-01-29, sentBy the ID of a contact, and customer the ID of a company. startsOn and endsOn are the days from which and until which what was sold runs. project is the ID of a project of the same customer, or of one without a customer, which then gets it. willRenew false says that nobody will renew the deal. Only close_deal wins, loses or reopens a deal, and one that is won or lost has no other stage. null clears any of these but stage, customer and willRenew. addContacts and removeContacts have IDs of contacts, and mainContact is one ID, who then takes part too. addLabels and removeLabels are names of labels that exist. addPages has IDs of pages, addLinks web addresses with a title, and removeLinks the IDs of links from read_deal. edits change passages of the description: old is copied exactly from read_deal and must occur once, an empty old adds new as a line at the end, and an empty new removes old. ${SET_FIELDS} Everything in one call is saved together or not at all. Everyone in the workspace sees the change, also when you work in an Only me thread.`,
  input,
  exclusive: () => true,
  ...prepared(planChange),
});
