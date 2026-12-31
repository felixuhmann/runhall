import { randomUUID } from "node:crypto";
import { NO_OWNER, createDealInput, currency as currencies, dealSourceName } from "@company/shared";
import { z } from "zod";
import type { WorkspaceRecords } from "../../../database/records.ts";
import { labelsCalled } from "../../issues/filter-by-name.rules.ts";
import { namedIds, valuesCalled } from "../../sales-fields/by-name.rules.ts";
import { setValues } from "../../sales-fields/sales-fields.service.ts";
import { SET_FIELDS, valueInWords } from "../../sales-fields/sales-fields.text.ts";
import { memberCalled } from "../../tools/people.ts";
import { prepared, refused, saved, signerOf } from "../../tools/plan.ts";
import { writes } from "../../tools/tool.ts";
import type { Approvable, Call } from "../../tools/tool.ts";
import { listOf, problemsIn, NOT_FOUND } from "../../tools/wording.text.ts";
import { isAmount, NO_CENTS, hundredths } from "../amounts.rules.ts";
import { dealWith, stageCalled, customerIds } from "../by-name.service.ts";
import { properties, names } from "../deals.schemas.ts";
import { addDeal } from "../deals.service.ts";
import { inCurrency, money } from "../deals.text.ts";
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

async function planNew(call: Call, given: z.output<typeof input>): Promise<Approvable | string> {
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
  const idOf = await customerIds(records, wanted);
  if (typeof idOf === "string") {
    return refused(idOf);
  }
  if (base && idOf(customer) !== base.companyId) {
    return refused("A renewal has the customer of the deal that it renews.");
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
    companyId: idOf(customer),
    stageId: stage.id,
    ownerId: owner?.userId ?? null,
    once: hundredths(once),
    monthly: hundredths(monthly),
    closesOn: given.closesOn === undefined ? (base?.closesOn ?? null) : given.closesOn,
    source: given.source === undefined ? (base?.source ?? null) : given.source,
    sentById: sentBy === null ? null : idOf(sentBy),
    contactIds: contacts.map(idOf),
    labelIds: labels.map(({ id }) => id),
  });
  if (error) {
    return refused(problemsIn(error));
  }
  const currency = currencies.parse((await records.workspaces.find())?.currency);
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
      await setValues(records, data.id, values);
      const { id, name } = data;
      return saved({
        text: `Created the deal “${name}” for “${company ?? data.companyId}” in ${stage.name}.`,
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
