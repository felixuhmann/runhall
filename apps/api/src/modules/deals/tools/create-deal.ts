import { randomUUID } from "node:crypto";
import { NO_OWNER, createDealInput, dealSourceName } from "@company/shared";
import type { CreateDealInput } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { customerWith } from "../../customers/by-name.service.ts";
import { labelsCalled } from "../../issues/filter-by-name.rules.ts";
import { namedIds, valuesCalled } from "../../sales-fields/by-name.rules.ts";
import { setValues } from "../../sales-fields/sales-fields.service.ts";
import { SET_FIELDS, valueInWords } from "../../sales-fields/sales-fields.text.ts";
import { memberCalled } from "../../tools/people.ts";
import { idsIn, prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { listOf, problemsIn, NOT_FOUND } from "../../tools/wording.text.ts";
import { isAmount, NO_CENTS, hundredths } from "../amounts.rules.ts";
import { contactsWith, dealWith, stageCalled } from "../by-name.service.ts";
import { properties, names } from "../deals.schemas.ts";
import type { DealRow } from "../deals.schemas.ts";
import { addDeal } from "../deals.service.ts";
import { money } from "../deals.text.ts";
import { addRenewal, renewalInput } from "../renewal.service.ts";

const input = z.object({
  renews: z.string().optional(),
  name: z.string().optional(),
  customer: z.string().optional(),
  stage: z.string().optional(),
  description: z.string().optional(),
  ...properties,
  contacts: names.optional(),
  labels: names.optional(),
});

type Given = z.output<typeof input>;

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

type Renewal = Exclude<Awaited<ReturnType<typeof renewing>>, string>;

/** Whom and what the call names, or why something is not there. */
async function findNamed(call: Call, given: Given, renewal: Renewal | null) {
  const { records } = call;
  const base = renewal?.input;
  const customer = given.customer ?? base?.companyId;
  if (customer === undefined) {
    return "Name the customer.";
  }
  const called = given.owner ? await memberCalled(call, given.owner) : null;
  if (typeof called === "string") {
    return called;
  }
  const kept = given.owner === undefined && base?.ownerId ? (renewal?.old.owner ?? null) : null;
  const stages = await records.stages.all();
  const stage = given.stage === undefined ? stages[0] : stageCalled(stages, given.stage);
  if (stage === undefined || typeof stage === "string") {
    return stage ?? NOT_FOUND;
  }
  const labels = labelsCalled(await records.labels.all(), given.labels ?? []);
  if (typeof labels === "string") {
    return labels;
  }
  const company = await customerWith(records, "company", customer);
  if (typeof company === "string") {
    return company;
  }
  const contacts = await contactsWith(records, {
    contacts: given.contacts ?? base?.contactIds,
    sentBy: given.sentBy,
  });
  if (typeof contacts === "string") {
    return contacts;
  }
  if (base && company.id !== base.companyId) {
    return "A renewal has the customer of the deal that it renews.";
  }
  if (!isAmount(given.once) || !isAmount(given.monthly)) {
    return NO_CENTS;
  }
  const values = valuesCalled(await records.fields.all(), "deal", given.fields ?? []);
  if (typeof values === "string") {
    return values;
  }
  return {
    owner: called ?? kept,
    stage,
    labels,
    values,
    company,
    contactIds: contacts.contactIds,
    sentById: contacts.sentById ?? null,
  };
}
type Named = Exclude<Awaited<ReturnType<typeof findNamed>>, string>;

/** What a card says about the new deal, without what is empty. */
async function fieldsOf(
  records: WorkspaceRecords,
  data: CreateDealInput,
  { owner, stage, labels, values, company }: Named,
  renewed: DealRow | undefined,
) {
  const currency = await records.workspaces.currency();
  const contactCalled = async (id: string) => (await records.contacts.find(id))?.name;
  const people = await Promise.all(data.contactIds.map(contactCalled));
  const fields: Array<[string, string | null | undefined]> = [
    ["Renews", renewed?.name],
    ["Customer", company.name],
    ["Project", renewed?.project?.name],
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
  return fields.flatMap(([name, value]) => (value ? [{ name, value }] : []));
}

async function planNew(call: Call, given: Given): Promise<Approvable | string> {
  const { records } = call;
  const renewal = given.renews === undefined ? null : await renewing(records, given.renews);
  if (typeof renewal === "string") {
    return refused(renewal);
  }
  const named = await findNamed(call, given, renewal);
  if (typeof named === "string") {
    return refused(named);
  }
  const { owner, stage, labels, values, company, contactIds, sentById } = named;
  const base = renewal?.input;
  const { data, error } = createDealInput.safeParse({
    id: base?.id ?? randomUUID(),
    name: given.name ?? base?.name ?? "",
    description: given.description ?? "",
    companyId: company.id,
    stageId: stage.id,
    ownerId: owner?.userId ?? null,
    once: given.once === undefined ? (base?.once ?? null) : hundredths(given.once),
    monthly: given.monthly === undefined ? (base?.monthly ?? null) : hundredths(given.monthly),
    closesOn: given.closesOn === undefined ? (base?.closesOn ?? null) : given.closesOn,
    source: given.source === undefined ? (base?.source ?? null) : given.source,
    sentById,
    contactIds,
    labelIds: labels.map(({ id }) => id),
  });
  if (error) {
    return refused(problemsIn(error));
  }
  return {
    title: `Create the deal “${data.name}”`,
    content: {
      kind: "fields",
      fields: await fieldsOf(records, data, named, renewal?.old),
    },
    plan: {
      ids: [
        data.stageId,
        // One of the same name can be there instead, after a merge.
        data.companyId,
        ...data.contactIds,
        ...(data.sentById ? [data.sentById] : []),
        ...(owner ? [owner.userId] : []),
        ...data.labelIds,
        ...values.flatMap(namedIds),
        ...idsIn(renewal?.old.project),
      ],
    },
    run: async () => {
      const by = signerOf(call);
      await (renewal
        ? addRenewal(records, by, renewal.old, { input: data, startsOn: renewal.startsOn })
        : addDeal(records, by, data));
      await setValues(records, data.id, values);
      const { id, name } = data;
      return saved({
        text: `Created the deal “${name}” for “${company.name}” in ${stage.name}.`,
        customer: { kind: "deal", id, name },
      });
    },
  };
}

/** Everyone in a workspace can see its deals and add some, and so can every agent. */
export const createDeal = writes({
  setting: { title: "Create deals", about: "Adds a deal under its own name." },
  description: `Creates a deal under your name. Everyone in the workspace and every agent can read it, also when you work in an Only me thread, so leave out what only the person you work for should know. Look with find_deals first, so that nothing is there twice. customer is the ID of a company from find_customers. create_customer makes a new one. stage is the name of a stage, and the first one unless you say otherwise. owner is the name of a member. once and monthly are amounts in the currency of the workspace, such as 24000 and 1800.5. Leave out what nobody has said yet. closesOn is the day it should close, such as 2027-01-29. sentBy is the ID of the contact who sent it, and then source is mostly referral. contacts are IDs of who takes part, the main one first. labels are names of labels that exist. description is Markdown. renews is the ID of a won deal that ends, and starts its renewal: customer, contacts, owner, values and project come from that deal, so give only what is different. A deal has one renewal. ${SET_FIELDS}`,
  input,
  // Nobody deletes the stage or the customer, and nobody leaves while they become the owner.
  exclusive: () => true,
  ...prepared(planNew),
});
