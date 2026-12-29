import { randomUUID } from "node:crypto";
import { endpoints } from "@company/shared";
import type {
  ChangeDealInput,
  ChangeSalesSettingsInput,
  CreateDealInput,
  Deal,
} from "@company/shared";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { addPage, found, join, outcome, person, problem } from "./harness.ts";
import type { Person } from "./harness.ts";

let ana: Person;
let sam: Person;

beforeAll(async () => {
  [ana, sam] = await Promise.all([person("Ana"), person("Sam")]);
});

const listDeals = (workspaceId: string) => ana.ask(endpoints.deals, { workspaceId }, null);
const stageNames = async (workspaceId: string) =>
  (await listDeals(workspaceId)).stages.map(({ name }) => name);
const readDeal = (workspaceId: string, dealId: string, reader = ana) =>
  reader.ask(endpoints.deal, { workspaceId, dealId }, null);
const changeDeal = (editor: Person, workspaceId: string, dealId: string, input: ChangeDealInput) =>
  editor.call(endpoints.changeDeal, { workspaceId, dealId }, input);
const changeSettings = (editor: Person, workspaceId: string, input: ChangeSalesSettingsInput) =>
  outcome(editor.call(endpoints.changeSalesSettings, { workspaceId }, input));
const trashDeal = (workspaceId: string, dealId: string) =>
  ana.ask(endpoints.trashDeal, { workspaceId, dealId }, null);
const trashCompany = (workspaceId: string, companyId: string) =>
  ana.ask(endpoints.trashCompany, { workspaceId, companyId }, null);
const addCompany = (workspaceId: string, name = "Northstar") =>
  ana.ask(
    endpoints.createCompany,
    { workspaceId },
    {
      id: randomUUID(),
      name,
      website: null,
      about: null,
      relationship: "prospect",
      ownerId: null,
      labelIds: [],
    },
  );
const addContact = (workspaceId: string, name = "Ren Ito", companyId: string | null = null) =>
  ana.ask(
    endpoints.createContact,
    { workspaceId },
    {
      id: randomUUID(),
      name,
      role: null,
      company: companyId ? { kind: "known", id: companyId } : { kind: "none" },
      emails: [],
      phone: null,
      link: null,
      ownerId: null,
      doNotContact: false,
    },
  );

/** A workspace with a company, its four stages and what makes a deal there. */
async function team() {
  const workspaceId = await found(ana);
  await join(ana, workspaceId, sam);
  const company = await addCompany(workspaceId);
  const { stages } = await listDeals(workspaceId);
  const stage = (name: string) => stages.find((it) => it.name === name)!;
  const newDeal = (input: Partial<CreateDealInput> = {}): CreateDealInput => ({
    id: randomUUID(),
    name: "Customer portal",
    description: "",
    companyId: company.id,
    stageId: stage("Lead").id,
    ownerId: null,
    once: null,
    monthly: null,
    closesOn: null,
    source: null,
    sentById: null,
    contactIds: [],
    labelIds: [],
    ...input,
  });
  const addDeal = (input: Partial<CreateDealInput> = {}) =>
    ana.ask(endpoints.createDeal, { workspaceId }, newDeal(input));
  return { workspaceId, company: { id: company.id, name: company.name }, stage, newDeal, addDeal };
}

const said = (activity: Deal["activity"]) =>
  activity.map(({ at: _, thread: _thread, by, ...line }) => ({ ...line, by: by.name }));
const missing = problem(404, "not_found");
const refused = problem(409, "changed_elsewhere");
const invalid = problem(400, "invalid");
const forbidden = problem(403, "forbidden");
const done = [200, "null"];

describe("a new deal", () => {
  it("is there once when the request comes twice at once", async () => {
    const { workspaceId, company, stage, newDeal } = await team();
    const [ren, kai] = [
      await addContact(workspaceId, "Ren Ito", company.id),
      await addContact(workspaceId, "Kai Brandt"),
    ];
    const label = { id: randomUUID(), name: "App" };
    await ana.ask(endpoints.createLabel, { workspaceId }, label);
    const input = newDeal({
      description: "They need it in spring.",
      stageId: stage("Proposal").id,
      ownerId: sam.id,
      once: 2_400_000,
      monthly: 180_000,
      closesOn: "2027-01-29",
      source: "referral",
      sentById: kai.id,
      contactIds: [ren.id, kai.id],
      labelIds: [label.id],
    });
    const send = () => ana.call(endpoints.createDeal, { workspaceId }, input);
    expect((await Promise.all([send(), send()])).map(({ status }) => status)).toEqual([200, 200]);
    const { stages, deals } = await listDeals(workspaceId);
    expect(stages.map(({ name }) => name)).toEqual([
      "Lead",
      "Qualified",
      "Proposal",
      "Negotiation",
    ]);
    const summary = {
      id: input.id,
      name: "Customer portal",
      company,
      stage: stage("Proposal"),
      owner: { userId: sam.id, name: "Sam" },
      once: 2_400_000,
      monthly: 180_000,
      closesOn: "2027-01-29",
      source: "referral",
      sentBy: { id: kai.id, name: "Kai Brandt" },
      mainContact: { id: ren.id, name: "Ren Ito" },
      labels: [label],
      lastContact: null,
      fields: {},
      state: "open",
      closedOn: null,
      lostReason: null,
      lostNote: null,
      startsOn: null,
      endsOn: null,
      project: null,
      renews: null,
      renewal: null,
      willRenew: true,
      addedOn: deals[0]?.addedOn,
    };
    expect(deals).toEqual([summary]);
    const deal = await readDeal(workspaceId, input.id, sam);
    expect(deal).toMatchObject({ ...summary, description: input.description });
    expect(deal.contacts.map(({ name }) => name)).toEqual(["Kai Brandt", "Ren Ito"]);
    expect(said(deal.activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "owner", by: "Ana", from: null, to: { userId: sam.id, name: "Sam" } },
    ]);
    await expect(ana.ask(endpoints.companies, { workspaceId }, null)).resolves.toMatchObject([
      { dealCount: 1 },
    ]);
  });

  it("names only what is there", async () => {
    const { workspaceId, newDeal } = await team();
    const stranger = await person("Stranger");
    const gone = await addCompany(workspaceId, "Harbor");
    await trashCompany(workspaceId, gone.id);
    for (const input of [
      { companyId: gone.id },
      { companyId: randomUUID() },
      { stageId: randomUUID() },
      { ownerId: stranger.id },
      { sentById: randomUUID() },
      { contactIds: [randomUUID()] },
      { labelIds: [randomUUID()] },
    ]) {
      await expect(
        outcome(ana.call(endpoints.createDeal, { workspaceId }, newDeal(input))),
      ).resolves.toEqual(invalid);
    }
    expect((await listDeals(workspaceId)).deals).toEqual([]);
  });
});

describe("changes of a deal", () => {
  it("are kept with their old and new value and with who made them", async () => {
    const { workspaceId, company, stage, addDeal } = await team();
    const { id } = await addDeal();
    const harbor = await addCompany(workspaceId, "Harbor");
    const [ren, kai] = [await addContact(workspaceId), await addContact(workspaceId, "Kai")];
    const label = { id: randomUUID(), name: "App" };
    await ana.ask(endpoints.createLabel, { workspaceId }, label);
    const [lead, proposal] = [stage("Lead"), stage("Proposal")];
    const changes: Array<ChangeDealInput> = [
      { property: "name", from: "Customer portal", to: "Portal" },
      { property: "description", from: "", to: "In spring." },
      { property: "company", from: company.id, to: harbor.id },
      { property: "stage", from: lead.id, to: proposal.id },
      { property: "owner", from: null, to: sam.id },
      { property: "once", from: null, to: 2_400_050 },
      { property: "monthly", from: null, to: 180_000 },
      { property: "closesOn", from: null, to: "2027-01-29" },
      { property: "source", from: null, to: "referral" },
      { property: "sentBy", from: null, to: kai.id },
      { property: "mainContact", from: null, to: ren.id },
      { property: "contact", contactId: kai.id, isOn: true },
      { property: "label", labelId: label.id, isOn: true },
    ];
    for (const change of changes) {
      expect((await changeDeal(sam, workspaceId, id, change)).status).toBe(200);
      expect((await changeDeal(ana, workspaceId, id, change)).status).toBe(200);
    }
    const deal = await readDeal(workspaceId, id);
    expect(deal.contacts.map(({ name }) => name)).toEqual(["Kai", "Ren Ito"]);
    const by = "Sam";
    expect(said(deal.activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "name", by, from: "Customer portal", to: "Portal" },
      { kind: "description", by },
      { kind: "company", by, from: company, to: { id: harbor.id, name: "Harbor" } },
      { kind: "stage", by, from: "Lead", to: "Proposal" },
      { kind: "owner", by, from: null, to: { userId: sam.id, name: "Sam" } },
      { kind: "once", by, from: null, to: 2_400_050 },
      { kind: "monthly", by, from: null, to: 180_000 },
      { kind: "closesOn", by, from: null, to: "2027-01-29" },
      { kind: "source", by, from: null, to: "referral" },
      { kind: "sentBy", by, from: null, to: { id: kai.id, name: "Kai" } },
      { kind: "mainContact", by, from: null, to: { id: ren.id, name: "Ren Ito" } },
      { kind: "contact", by, contact: { id: kai.id, name: "Kai" }, added: true },
      { kind: "label", by, label, added: true },
    ]);
  });

  it("collide only in the same property", async () => {
    const { workspaceId, stage, addDeal } = await team();
    const { id } = await addDeal();
    const from = stage("Lead").id;
    const move = (editor: Person, to: string) =>
      outcome(changeDeal(editor, workspaceId, id, { property: "stage", from, to: stage(to).id }));
    expect((await move(ana, "Proposal"))[0]).toBe(200);
    await expect(move(sam, "Negotiation")).resolves.toEqual(refused);
    expect((await move(sam, "Proposal"))[0]).toBe(200);
    const once = { property: "once", from: null, to: 100 } as const;
    expect((await changeDeal(sam, workspaceId, id, once)).status).toBe(200);
    const { activity, stage: now } = await readDeal(workspaceId, id);
    expect(now.name).toBe("Proposal");
    expect(said(activity).filter(({ kind }) => kind === "stage")).toEqual([
      { kind: "stage", by: "Ana", from: "Lead", to: "Proposal" },
    ]);
  });

  it("leave no main contact when that one takes part no more", async () => {
    const { workspaceId, addDeal } = await team();
    const ren = await addContact(workspaceId);
    const { id } = await addDeal({ contactIds: [ren.id], sentById: ren.id });
    const leave = { property: "contact", contactId: ren.id, isOn: false } as const;
    expect((await changeDeal(sam, workspaceId, id, leave)).status).toBe(200);
    await expect(readDeal(workspaceId, id)).resolves.toMatchObject({
      contacts: [],
      mainContact: null,
      sentBy: { id: ren.id, name: "Ren Ito" },
    });
    await ana.ask(endpoints.deleteContact, { workspaceId, contactId: ren.id }, null);
    await expect(readDeal(workspaceId, id)).resolves.toMatchObject({ sentBy: null });
  });

  it("link pages and web addresses once each, and hide a hidden page", async () => {
    const { workspaceId, addDeal } = await team();
    const { id } = await addDeal();
    const open = await addPage(ana, workspaceId, { title: "Offer" });
    const hidden = await addPage(ana, workspaceId, {
      title: "Prices",
      access: { kind: "selected", readerIds: [ana.id], roleIds: [] },
    });
    const link = (editor: Person, to: Extract<ChangeDealInput, { property: "link" }>["to"]) =>
      changeDeal(editor, workspaceId, id, { property: "link", to });
    for (const pageId of [open.id, open.id, hidden.id]) {
      expect((await link(ana, { kind: "page", pageId })).status).toBe(200);
    }
    await expect(outcome(link(sam, { kind: "page", pageId: hidden.id }))).resolves.toEqual(invalid);
    const titles = async (reader: Person) =>
      (await readDeal(workspaceId, id, reader)).links.map(({ title }) => title);
    await expect(titles(ana)).resolves.toEqual(["Offer", "Prices"]);
    await expect(titles(sam)).resolves.toEqual(["Offer"]);
    await expect(
      sam.ask(endpoints.page, { workspaceId, pageId: open.id }, null),
    ).resolves.toMatchObject({ deals: [{ id, name: "Customer portal" }] });
  });
});

describe("Trash", () => {
  it("takes the deals of a company along, and brings back exactly those", async () => {
    const { workspaceId, company, addDeal } = await team();
    const [portal, website] = [await addDeal(), await addDeal({ name: "Website" })];
    await trashDeal(workspaceId, website.id);
    await trashCompany(workspaceId, company.id);
    expect((await listDeals(workspaceId)).deals).toEqual([]);
    const inTrash = await ana.ask(endpoints.trashedCustomers, { workspaceId }, null);
    expect(inTrash).toEqual(
      expect.arrayContaining([
        { kind: "company", ...company, withCompany: null, daysLeft: 30 },
        {
          kind: "deal",
          id: portal.id,
          name: "Customer portal",
          withCompany: company,
          daysLeft: 30,
        },
        { kind: "deal", id: website.id, name: "Website", withCompany: null, daysLeft: 30 },
      ]),
    );
    // A deal is always one with a company, so its company comes back first.
    for (const { id } of [portal, website]) {
      await expect(
        outcome(ana.call(endpoints.restoreDeal, { workspaceId, dealId: id }, null)),
      ).resolves.toEqual(problem(409, "company_in_trash"));
    }
    await sam.ask(endpoints.restoreCompany, { workspaceId, companyId: company.id }, null);
    expect((await listDeals(workspaceId)).deals.map(({ id }) => id)).toEqual([portal.id]);
    await sam.ask(endpoints.restoreDeal, { workspaceId, dealId: website.id }, null);
    const { activity } = await readDeal(workspaceId, website.id);
    expect(said(activity)).toEqual([
      { kind: "created", by: "Ana" },
      { kind: "trashed", by: "Ana" },
      { kind: "restored", by: "Sam" },
    ]);
  });

  it("refuses to use the ID of a deal again that is there", async () => {
    const { workspaceId, newDeal } = await team();
    const input = newDeal();
    await ana.ask(endpoints.createDeal, { workspaceId }, input);
    await trashDeal(workspaceId, input.id);
    await expect(outcome(ana.call(endpoints.createDeal, { workspaceId }, input))).resolves.toEqual(
      problem(409, "already_created"),
    );
  });
});

describe("the settings of Sales", () => {
  it("add, rename and order stages, each name once", async () => {
    const { workspaceId, stage, addDeal } = await team();
    const { id } = await addDeal();
    const signed = { change: "addStage", id: randomUUID(), name: "Contract sent" } as const;
    await expect(changeSettings(ana, workspaceId, signed)).resolves.toEqual(done);
    await expect(changeSettings(ana, workspaceId, signed)).resolves.toEqual(done);
    const taken = problem(409, "stage_exists");
    await expect(
      changeSettings(ana, workspaceId, { ...signed, id: randomUUID(), name: "contract SENT" }),
    ).resolves.toEqual(taken);
    const rename = (from: string, to: string) =>
      changeSettings(ana, workspaceId, {
        change: "renameStage",
        id: stage("Lead").id,
        from,
        to,
      });
    await expect(rename("Lead", "Proposal")).resolves.toEqual(taken);
    await expect(rename("Lead", "First talk")).resolves.toEqual(done);
    await expect(rename("Lead", "Contact")).resolves.toEqual(refused);

    const ids = (await listDeals(workspaceId)).stages.map((it) => it.id);
    const order = (from: Array<string>, to: Array<string>) =>
      changeSettings(ana, workspaceId, { change: "orderStages", from, to });
    await expect(order(ids, ids.toReversed())).resolves.toEqual(done);
    await expect(order(ids, ids.toReversed())).resolves.toEqual(done);
    await expect(order(ids, [...ids.slice(1), ids[0]!])).resolves.toEqual(refused);
    await expect(order(ids.toReversed(), ids.slice(1))).resolves.toEqual(invalid);
    await expect(stageNames(workspaceId)).resolves.toEqual([
      "Contract sent",
      "Negotiation",
      "Proposal",
      "Qualified",
      "First talk",
    ]);
    // A new name is no step of a deal.
    const { activity, stage: now } = await readDeal(workspaceId, id);
    expect(now.name).toBe("First talk");
    expect(said(activity)).toEqual([{ kind: "created", by: "Ana" }]);
  });

  it("delete a stage only when its deals go to another one", async () => {
    const { workspaceId, stage, addDeal } = await team();
    const stageId = stage("Qualified").id;
    const deals = [await addDeal({ stageId }), await addDeal({ stageId, name: "Website" })];
    const trashed = await addDeal({ stageId, name: "Audit" });
    await trashDeal(workspaceId, trashed.id);
    const remove = (id: string, to: string | null) =>
      changeSettings(ana, workspaceId, { change: "deleteStage", id, to });
    await expect(remove(stageId, null)).resolves.toEqual(problem(409, "stage_in_use"));
    await expect(remove(stageId, stageId)).resolves.toEqual(invalid);
    await expect(remove(stageId, randomUUID())).resolves.toEqual(invalid);
    await expect(remove(stageId, stage("Proposal").id)).resolves.toEqual(done);
    await expect(remove(stageId, stage("Proposal").id)).resolves.toEqual(done);
    const now = await listDeals(workspaceId);
    expect(now.stages.map(({ name }) => name)).toEqual(["Lead", "Proposal", "Negotiation"]);
    expect(now.deals.map((deal) => deal.stage.name)).toEqual(["Proposal", "Proposal"]);
    for (const { id } of deals) {
      expect(said((await readDeal(workspaceId, id)).activity).slice(1)).toEqual([
        { kind: "stage", by: "Ana", from: "Qualified", to: "Proposal" },
      ]);
    }
    await expect(
      ana.ask(endpoints.restoreDeal, { workspaceId, dealId: trashed.id }, null),
    ).resolves.toMatchObject({ stage: { name: "Proposal" } });

    await expect(remove(stage("Lead").id, null)).resolves.toEqual(done);
    await expect(remove(stage("Negotiation").id, null)).resolves.toEqual(done);
    await expect(remove(stage("Proposal").id, null)).resolves.toEqual(problem(409, "stage_in_use"));
    for (const { id } of [...deals, trashed]) {
      await trashDeal(workspaceId, id);
    }
    await expect(remove(stage("Proposal").id, null)).resolves.toEqual(invalid);
  });

  it("change the currency and no amount", async () => {
    const { workspaceId, addDeal } = await team();
    await addDeal({ once: 100_000 });
    const change = { change: "currency", from: "EUR", to: "USD" } as const;
    await expect(changeSettings(ana, workspaceId, change)).resolves.toEqual(done);
    await expect(changeSettings(ana, workspaceId, { ...change, to: "GBP" })).resolves.toEqual(
      refused,
    );
    await expect(ana.ask(endpoints.workspace, { workspaceId }, null)).resolves.toMatchObject({
      currency: "USD",
    });
    expect((await listDeals(workspaceId)).deals).toMatchObject([{ once: 100_000 }]);
  });

  it("are changed only by the owner and admins", async () => {
    const { workspaceId, stage } = await team();
    const change = { change: "deleteStage", id: stage("Lead").id, to: null } as const;
    await expect(changeSettings(sam, workspaceId, change)).resolves.toEqual(forbidden);
    await ana.ask(endpoints.changeRole, { workspaceId, userId: sam.id }, { role: "admin" });
    await expect(changeSettings(sam, workspaceId, change)).resolves.toEqual(done);
  });
});

describe("the team", () => {
  it("leaves deals without an owner when that one goes, also in Trash", async () => {
    const { workspaceId, addDeal } = await team();
    const mine = { ownerId: sam.id };
    const [first, trashed] = [await addDeal(mine), await addDeal(mine)];
    const kept = await addDeal({ ownerId: ana.id });
    await trashDeal(workspaceId, trashed.id);
    await ana.ask(endpoints.removeMember, { workspaceId, userId: sam.id }, null);
    await ana.ask(endpoints.restoreDeal, { workspaceId, dealId: trashed.id }, null);
    for (const { id } of [first, trashed]) {
      const { owner, activity } = await readDeal(workspaceId, id);
      expect(owner).toBeNull();
      expect(said(activity)).toContainEqual({
        kind: "owner_left",
        by: "Ana",
        who: { userId: sam.id, name: "Sam" },
      });
    }
    expect((await readDeal(workspaceId, kept.id)).owner?.name).toBe("Ana");
  });

  it("takes a deleted label off deals, which say so", async () => {
    const { workspaceId, addDeal } = await team();
    const label = { id: randomUUID(), name: "App" };
    await ana.ask(endpoints.createLabel, { workspaceId }, label);
    const { id } = await addDeal({ labelIds: [label.id, label.id] });
    await sam.ask(endpoints.deleteLabel, { workspaceId, labelId: label.id }, null);
    const { labels, activity } = await readDeal(workspaceId, id);
    expect(labels).toEqual([]);
    expect(said(activity).at(-1)).toEqual({ kind: "label", by: "Sam", label, added: false });
  });

  it("says nothing about its deals to another workspace", async () => {
    const { workspaceId, addDeal } = await team();
    const { id } = await addDeal();
    const other = await found(sam);
    const elsewhere = { workspaceId: other, dealId: id };
    const stranger = await person("Stranger");
    for (const answer of [
      sam.call(endpoints.deal, elsewhere, null),
      sam.call(endpoints.changeDeal, elsewhere, {
        property: "name",
        from: "Customer portal",
        to: "Taken",
      }),
      sam.call(endpoints.trashDeal, elsewhere, null),
      sam.call(endpoints.restoreDeal, elsewhere, null),
      stranger.call(endpoints.deals, { workspaceId }, null),
    ]) {
      await expect(outcome(answer)).resolves.toEqual(missing);
    }
    expect((await sam.ask(endpoints.deals, { workspaceId: other }, null)).stages).toHaveLength(4);
  });
});
