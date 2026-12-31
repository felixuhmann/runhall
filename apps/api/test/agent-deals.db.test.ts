import { randomUUID } from "node:crypto";
import { api } from "@company/shared";
import type { CreateDealInput } from "@company/shared";
import { describe, expect, it } from "vite-plus/test";
import { allow, calls, jay, onlyCard, owner, team } from "./cards.ts";
import { addPage, read, untilRun } from "./harness.ts";
import type { Target } from "./harness.ts";

interface Call {
  name: string;
  input: object;
}
const find = (input: object = {}): Call => ({ name: "find_deals", input });
const open = (id: string): Call => ({ name: "read_deal", input: { id } });
const create = (input: object): Call => ({ name: "create_deal", input });
const change = (id: string, input: object): Call => ({
  name: "change_deal",
  input: { id, ...input },
});
const settings = (to: object): Call => ({
  name: "change_sales_settings",
  input: { change: to },
});
const trash = (kind: string, id: string): Call => ({ name: "move_to_trash", input: { kind, id } });
const restore = (kind: string, id: string): Call => ({ name: "restore", input: { kind, id } });

const dealNow = (workspaceId: string, dealId: string) =>
  owner.ask(api.deals.read, { workspaceId, dealId }, null);
const listDeals = (workspaceId: string) => owner.ask(api.deals.list, { workspaceId }, null);
const contentOf = (workspaceId: string, requestId: string) =>
  jay.ask(api.requests.readContent, { workspaceId, requestId }, null);

async function results(target: Target) {
  const { events } = await read(owner, target);
  const all = await Promise.all(
    events
      .filter(({ kind }) => kind === "step" || kind === "result")
      .map(({ position }) =>
        owner.ask(
          api.conversations.readStepResults,
          { ...target, position: String(position) },
          null,
        ),
      ),
  );
  return all.flatMap((it) => it.results);
}

/** A team with the company Northstar and its contact Ren, and what each call of its agent gave. */
async function desk() {
  const { ask, ...rest } = await team();
  const { workspaceId } = rest;
  const addCompany = async (name: string) => {
    const id = randomUUID();
    const none = { website: null, about: null, ownerId: null, labelIds: [] };
    await owner.ask(
      api.companies.create,
      { workspaceId },
      { ...none, id, name, relationship: "prospect" },
    );
    return id;
  };
  const addContact = async (name: string, at: string | null = null) => {
    const id = randomUUID();
    await owner.ask(
      api.contacts.create,
      { workspaceId },
      {
        id,
        name,
        role: "Head of Product",
        company: at === null ? { kind: "none" } : { kind: "known", id: at },
        emails: [],
        phone: null,
        link: null,
        ownerId: null,
        doNotContact: false,
      },
    );
    return id;
  };
  const mergeCompany = async (otherId: string, intoId: string) => {
    const both = { workspaceId, companyId: intoId, otherId };
    const { state } = await owner.ask(api.companies.previewMerge, both, null);
    await owner.ask(api.companies.merge, both, { take: [], state });
  };
  const mergeContact = async (otherId: string, intoId: string) => {
    const both = { workspaceId, contactId: intoId, otherId };
    const { state } = await owner.ask(api.contacts.previewMerge, both, null);
    await owner.ask(api.contacts.merge, both, { take: [], state });
  };
  const companyId = await addCompany("Northstar");
  const contactId = await addContact("Ren Ito", companyId);
  const { stages } = await listDeals(workspaceId);
  const addDeal = (input: Partial<CreateDealInput> = {}, stage = "Lead") =>
    owner.ask(
      api.deals.create,
      { workspaceId },
      {
        id: randomUUID(),
        name: "Customer portal",
        description: "",
        companyId,
        stageId: stages.find(({ name }) => name === stage)!.id,
        ownerId: null,
        once: null,
        monthly: null,
        closesOn: null,
        source: null,
        sentById: null,
        contactIds: [],
        labelIds: [],
        ...input,
      },
    );
  const start = async (tools: Array<Call>, who = owner) => {
    const target = await ask(calls(...tools), undefined, who);
    await untilRun(who, target, "complete");
    return target;
  };
  return {
    ...rest,
    companyId,
    contactId,
    addCompany,
    addContact,
    mergeCompany,
    mergeContact,
    addDeal,
    start,
    run: async (...tools: Array<Call>) => results(await start(tools)),
  };
}

describe.concurrent("tools for deals", () => {
  it("find deals by the filters of people, with the sum of all that fit", async () => {
    const { companyId, contactId, addDeal, run } = await desk();
    await addDeal(
      { ownerId: jay.id, once: 2_400_000, monthly: 180_000, closesOn: "2027-01-29" },
      "Proposal",
    );
    await addDeal({ name: "Website", once: 4_000_050, contactIds: [contactId] });
    await addDeal({ name: "Audit" });
    const portal = "- **Customer portal** · Northstar · Proposal · €24,000 + €1,800 a month · Jay";
    const website = "- **Website** · Northstar · Lead · €40,000.50";
    const audit = "- **Audit** · Northstar · Lead · No value yet";
    await expect(
      run(
        find(),
        find({ order: "value", customer: [companyId] }),
        find({ stage: ["proposal"], owner: ["Jay"] }),
        find({ words: "ren website" }),
        find({ closes: ["none"], source: ["none"], stage: ["Lead"], words: "audit" }),
        find({ label: ["none"], source: ["event"] }),
        find({ stage: ["Won"] }),
        find({ owner: ["Zoe"] }),
        find({ customer: [randomUUID()] }),
      ),
    ).resolves.toEqual([
      `${portal}\n${audit}\n${website}\n\nTogether €64,000.50 + €1,800 a month.`,
      `${portal}\n${website}\n${audit}\n\nTogether €64,000.50 + €1,800 a month.`,
      `${portal}\n\nTogether €24,000 + €1,800 a month.`,
      `${website}\n\nTogether €40,000.50.`,
      audit,
      "It found none.",
      "There is no stage called “Won”. The stages are Lead, Qualified, Proposal, and Negotiation.",
      "There is no person called “Zoe”. The people are Mira and Jay.",
      expect.stringContaining("There is no company with the ID"),
    ]);
  });

  it("create a deal under the name of the agent, in the first stage", async () => {
    const { workspaceId, companyId, contactId, run } = await desk();
    const said = await run(
      create({ name: "Audit", customer: companyId }),
      create({
        name: "Customer portal",
        customer: companyId,
        stage: "proposal",
        owner: "Jay",
        once: 24_000,
        monthly: 1800.5,
        closesOn: "2027-01-29",
        source: "referral",
        sentBy: contactId,
        contacts: [contactId],
        description: "They need it in spring.",
      }),
      create({ name: "Wrong", customer: contactId }),
      create({ name: "Wrong", customer: companyId, stage: "Won" }),
      create({ name: "Wrong", customer: companyId, once: 0 }),
      create({ name: "Wrong", customer: companyId, once: 1.234 }),
      create({ name: "Wrong", customer: companyId, contacts: [companyId] }),
    );
    expect(said.slice(0, 2)).toEqual([
      "Created the deal “Audit” for “Northstar” in Lead.",
      "Created the deal “Customer portal” for “Northstar” in Proposal.",
    ]);
    expect(said.slice(2).every((it) => it.endsWith("Nothing was saved."))).toBe(true);
    const { deals } = await listDeals(workspaceId);
    expect(deals).toMatchObject([
      { name: "Audit", stage: { name: "Lead" }, once: null },
      {
        name: "Customer portal",
        owner: { name: "Jay" },
        once: 2_400_000,
        monthly: 180_050,
        sentBy: { name: "Ren Ito" },
        mainContact: { name: "Ren Ito" },
      },
    ]);
    const { activity, description } = await dealNow(workspaceId, deals[1]!.id);
    expect(description).toBe("They need it in spring.");
    const by = { name: "Research" };
    expect(activity).toMatchObject([
      { kind: "created", by },
      { kind: "owner", by, to: { name: "Jay" } },
    ]);
  });

  it("change everything that a person can change, all of one call or nothing", async () => {
    const { workspaceId, contactId, addDeal, run } = await desk();
    const harbor = randomUUID();
    await owner.ask(
      api.companies.create,
      { workspaceId },
      {
        id: harbor,
        name: "Harbor",
        website: null,
        about: null,
        relationship: "prospect",
        ownerId: null,
        labelIds: [],
      },
    );
    await owner.ask(api.labels.create, { workspaceId }, { id: randomUUID(), name: "App" });
    const notes = await addPage(owner, workspaceId, { title: "Notes" });
    const { id } = await addDeal({ description: "Due in spring." });
    const said = await run(
      change(id, { stage: "Negotiation", once: 100, owner: "Zoe" }),
      change(id, { stage: "Negotiation", once: 24_000, monthly: 1800, owner: "Jay" }),
      change(id, {
        name: "Portal",
        customer: harbor,
        closesOn: "2027-01-29",
        source: "referral",
        sentBy: contactId,
        mainContact: contactId,
        addLabels: ["app"],
        addPages: [notes.id],
        addLinks: [{ url: "https://example.com/board", title: "Board" }],
      }),
      change(id, { edits: [{ old: "spring", new: "summer" }] }),
      change(id, { edits: [{ old: "winter", new: "summer" }] }),
      change(id, { stage: "Negotiation" }),
      change(id, { owner: null, monthly: null, removeLabels: ["App"] }),
      change(contactId, { stage: "Lead" }),
    );
    expect(said).toEqual([
      "There is no member called “Zoe”. The members are Mira and Jay. Nothing was saved.",
      "Changed the deal “Customer portal”: stage Lead → Negotiation, owner None → Jay, once None → €24,000, monthly None → €1,800.",
      expect.stringContaining("customer Northstar → Harbor"),
      "Changed the deal “Portal”: description.",
      expect.stringContaining("Read the deal again. Nothing was saved."),
      "“Portal” is already so. Nothing was changed.",
      "Changed the deal “Portal”: owner Jay → None, monthly €1,800 → None, removes the label App.",
      `There is no deal with the ID “${contactId}”. It may be in Trash. Look with find_deals. Nothing was saved.`,
    ]);
    const now = await dealNow(workspaceId, id);
    expect(now).toMatchObject({
      name: "Portal",
      description: "Due in summer.",
      company: { name: "Harbor" },
      stage: { name: "Negotiation" },
      owner: null,
      once: 2_400_000,
      monthly: null,
      closesOn: "2027-01-29",
      source: "referral",
      sentBy: { name: "Ren Ito" },
      mainContact: { name: "Ren Ito" },
      contacts: [{ name: "Ren Ito" }],
      labels: [],
    });
    expect(now.links.map(({ title }) => title)).toEqual(["Board", "Notes"]);
    const removed = await run(
      change(id, { removeContacts: [contactId], removeLinks: now.links.map((link) => link.id) }),
    );
    expect(removed[0]).toContain("removes the contact Ren Ito");
    await expect(dealNow(workspaceId, id)).resolves.toMatchObject({
      contacts: [],
      mainContact: null,
      links: [],
    });
  });

  it("read a deal with its contacts, links and history, and a company with its deals", async () => {
    const { workspaceId, companyId, contactId, addDeal, run } = await desk();
    const { id } = await addDeal({
      description: "Due in spring.",
      once: 100_000,
      contactIds: [contactId],
    });
    const [notes, prices] = [
      await addPage(owner, workspaceId, { title: "Notes" }),
      await addPage(owner, workspaceId, {
        title: "Prices",
        access: { kind: "selected", readerIds: [], roleIds: [] },
      }),
    ];
    for (const page of [notes, prices]) {
      await owner.ask(
        api.deals.change,
        { workspaceId, dealId: id },
        { property: "link", to: { kind: "page", pageId: page.id } },
      );
    }
    const line = "**Customer portal** · Northstar · Lead · €1,000";
    const [deal, company, page] = await run(
      open(id),
      { name: "read_customer", input: { kind: "company", id: companyId } },
      { name: "read_page", input: { pageId: notes.id } },
    );
    expect(deal).toContain(
      `${line}\n\nDue in spring.\n\n- **Ren Ito** · Head of Product\n- <page:${notes.id}>\n\n`,
    );
    expect(deal).toContain("Mira: Deal created");
    expect(deal).not.toContain(prices.id);
    expect(company).toContain(`- ${line}`);
    expect(page).toBeDefined();
  });

  it("show a card under Ask, and save nothing when someone moved the deal since", async () => {
    const { workspaceId, agentId, setRule, addDeal, start } = await desk();
    await setRule("ask", "on", agentId, "change_deal");
    const { id, stage } = await addDeal();
    const asked = await start([change(id, { stage: "Proposal", once: 500 })]);
    const card = await onlyCard(asked);
    expect(card.title).toBe("Change the deal “Customer portal”");
    await expect(contentOf(workspaceId, card.id)).resolves.toEqual({
      kind: "fields",
      fields: [
        { name: "Stage", value: "Lead → Proposal" },
        { name: "Once", value: "None → €500" },
      ],
    });
    const { stages } = await listDeals(workspaceId);
    const to = stages.find(({ name }) => name === "Qualified")!.id;
    await owner.ask(
      api.deals.change,
      { workspaceId, dealId: id },
      { property: "stage", from: stage.id, to },
    );
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    await expect(dealNow(workspaceId, id)).resolves.toMatchObject({
      stage: { name: "Qualified" },
      once: null,
    });
  });

  it("take the ID of a customer that was merged for the one that stayed", async () => {
    const { workspaceId, companyId, contactId, run, start, ...add } = await desk();
    const oldCompany = await add.addCompany("Northstar GmbH");
    const oldContact = await add.addContact("R. Ito");
    await add.mergeCompany(oldCompany, companyId);
    await add.mergeContact(oldContact, contactId);
    const [created] = await run(
      create({ name: "Audit", customer: oldCompany, sentBy: oldContact, contacts: [oldContact] }),
    );
    expect(created).toBe("Created the deal “Audit” for “Northstar” in Lead.");
    const [audit] = (await listDeals(workspaceId)).deals;
    const ren = { id: contactId, name: "Ren Ito" };
    expect(audit).toMatchObject({ company: { id: companyId }, sentBy: ren, mainContact: ren });
    const { id } = audit!;
    await expect(
      run(
        find({ customer: [oldCompany] }),
        change(id, { mainContact: null, sentBy: null }),
        change(id, { customer: oldCompany, mainContact: oldContact, sentBy: oldContact }),
        {
          name: "log_activity",
          input: {
            on: "deal",
            id,
            kind: "call",
            day: "2026-01-05",
            text: "They need it in spring.",
            contacts: [oldContact],
          },
        },
      ),
    ).resolves.toEqual([
      expect.stringContaining("- **Audit** · Northstar · Lead"),
      expect.stringContaining("Changed the deal “Audit”"),
      "Changed the deal “Audit”: sent by None → Ren Ito, main contact None → Ren Ito.",
      "Logged a call with Ren Ito of 2026-01-05 on the deal “Audit”.",
    ]);
    const { events } = await read(owner, await start([find({ customer: [oldCompany] })]));
    expect(events.flatMap((it) => (it.kind === "step" ? it.lookups : []))).toMatchObject([
      { kind: "customers", filter: ["Northstar"], found: 1 },
    ]);
  });

  it("save nothing when a customer of the card was merged into another of the same name", async () => {
    const { workspaceId, agentId, companyId, contactId, setRule, addDeal, start, ...add } =
      await desk();
    for (const tool of ["create_deal", "change_deal", "log_activity"]) {
      await setRule("ask", "on", agentId, tool);
    }
    const [otherCompany, otherContact] = [
      await add.addCompany("Northstar"),
      await add.addContact("Ren Ito", companyId),
    ];
    const harbor = await add.addCompany("Harbor");
    // Beside the one that goes, each call names another one that stays.
    const ida = await add.addContact("Ida Berg");
    const { id } = await addDeal({ companyId: harbor });
    const call = { kind: "call", day: "2026-01-05", text: "They need it." };
    const log = (input: object): Call => ({ name: "log_activity", input: { ...call, ...input } });
    const asked = await Promise.all(
      [
        create({ name: "Of the company", customer: companyId }),
        create({ name: "With the contact", customer: harbor, contacts: [ida, contactId] }),
        create({ name: "Sent", customer: harbor, sentBy: contactId, contacts: [ida] }),
        change(id, { addContacts: [ida, contactId] }),
        change(id, { sentBy: contactId, addContacts: [ida] }),
        change(id, { mainContact: contactId, sentBy: ida }),
        change(id, { customer: companyId }),
        log({ on: "deal", id, contacts: [ida, contactId] }),
        log({ on: "company", id: companyId }),
      ].map((tool) => start([tool])),
    );
    const open = await Promise.all(
      asked.map(async (target) => ({ target, card: await onlyCard(target) })),
    );
    await add.mergeCompany(companyId, otherCompany);
    await add.mergeContact(contactId, otherContact);
    for (const { target, card } of open) {
      await allow(owner, target, card);
    }
    await Promise.all(open.map(({ target }) => untilRun(owner, target, "complete")));
    const { deals } = await listDeals(workspaceId);
    expect(deals.map(({ name }) => name)).toEqual(["Customer portal"]);
    const { company, contacts, sentBy, activity } = await dealNow(workspaceId, id);
    expect({ company: company.name, contacts, sentBy }).toEqual({
      company: "Harbor",
      contacts: [],
      sentBy: null,
    });
    expect(activity.map(({ kind }) => kind)).toEqual(["created"]);
    const northstar = { workspaceId, companyId: otherCompany };
    const now = await owner.ask(api.companies.read, northstar, null);
    expect(now.activity.filter(({ kind }) => kind === "logged")).toEqual([]);
  });

  it("take off a contact by the ID of one that was merged into it", async () => {
    const { workspaceId, contactId, addDeal, run, ...add } = await desk();
    const first = await add.addContact("R. Ito");
    const second = await add.addContact("Ren I.");
    await add.mergeContact(first, second);
    await add.mergeContact(second, contactId);
    const gone = await add.addContact("Ida Berg");
    const { id } = await addDeal({ contactIds: [contactId, gone] });
    await owner.ask(api.contacts.trash, { workspaceId, contactId: gone }, null);
    await expect(
      run(
        change(id, { removeContacts: [gone] }),
        change(id, { removeContacts: [randomUUID()] }),
        change(id, { removeContacts: [first] }),
      ),
    ).resolves.toEqual([
      "“Customer portal” is already so. Nothing was changed.",
      "“Customer portal” is already so. Nothing was changed.",
      "Changed the deal “Customer portal”: removes the contact Ren Ito.",
    ]);
    await expect(dealNow(workspaceId, id)).resolves.toMatchObject({ contacts: [] });
  });

  it("add and remove a contact once, whichever of its IDs a call names", async () => {
    const { workspaceId, companyId, contactId, addDeal, run, ...add } = await desk();
    const old = await add.addContact("R. Ito");
    const ida = await add.addContact("Ida Berg");
    await add.mergeContact(old, contactId);
    const { id } = await addDeal();
    await expect(
      run(
        change(id, { addContacts: [old, ida, contactId] }),
        change(id, { removeContacts: [contactId, old] }),
        create({ name: "Audit", customer: companyId, contacts: [old, contactId, ida] }),
      ),
    ).resolves.toEqual([
      "Changed the deal “Customer portal”: adds the contact Ren Ito, adds the contact Ida Berg.",
      "Changed the deal “Customer portal”: removes the contact Ren Ito.",
      "Created the deal “Audit” for “Northstar” in Lead.",
    ]);
    const { activity } = await dealNow(workspaceId, id);
    expect(activity.filter(({ kind }) => kind === "contact")).toHaveLength(3);
    const contactsOf = async (dealId: string) =>
      (await dealNow(workspaceId, dealId)).contacts.map(({ name }) => name).toSorted();
    await expect(contactsOf(id)).resolves.toEqual(["Ida Berg"]);
    const { deals } = await listDeals(workspaceId);
    const audit = deals.find(({ name }) => name === "Audit");
    expect(audit?.mainContact).toMatchObject({ id: contactId });
    await expect(contactsOf(audit!.id)).resolves.toEqual(["Ida Berg", "Ren Ito"]);
  });

  it("move a deal to Trash, and restore it only after its company", async () => {
    const { workspaceId, agentId, companyId, setRule, addDeal, run } = await desk();
    for (const tool of ["move_to_trash", "restore"]) {
      await setRule("on", "ask", agentId, tool);
    }
    const { id } = await addDeal();
    await expect(
      run(
        trash("deal", id),
        restore("deal", "portal"),
        trash("company", companyId),
        restore("deal", id),
        restore("company", companyId),
        restore("deal", id),
        trash("company", companyId),
      ),
    ).resolves.toEqual([
      "Moved the deal “Customer portal” to Trash.",
      `There is no deal “portal” in Trash. In Trash are Customer portal (${id}). Nothing was changed.`,
      "Moved the company “Northstar” to Trash with Ren Ito.",
      `Its customer “Northstar” (${companyId}) is in Trash. Restore that company first. Nothing was changed.`,
      "Restored the company “Northstar” with Ren Ito.",
      "Restored the deal “Customer portal”.",
      "Moved the company “Northstar” to Trash with Ren Ito and Customer portal.",
    ]);
    expect((await listDeals(workspaceId)).deals).toEqual([]);
  });
});

describe.concurrent("the settings of Sales", () => {
  it("change only for the owner and admins", async () => {
    const { workspaceId, agentId, setRule, start, addDeal } = await desk();
    await addDeal({}, "Qualified");
    await setRule("on", "ask", agentId, "change_sales_settings");
    const mira = await start([
      settings({ what: "addStage", name: "Contract sent" }),
      settings({ what: "addStage", name: "lead" }),
      settings({ what: "addStage", name: "Won" }),
      settings({ what: "renameStage", stage: "Lead", to: "First talk" }),
      settings({ what: "deleteStage", stage: "Qualified", dealsTo: null }),
      settings({ what: "deleteStage", stage: "Qualified", dealsTo: "Proposal" }),
      settings({
        what: "orderStages",
        stages: ["First talk", "Contract sent", "Proposal", "Negotiation"],
      }),
      settings({ what: "currency", to: "USD" }),
      settings({ what: "currency", to: "USD" }),
    ]);
    const stages = "First talk, Contract sent, Proposal, and Negotiation";
    await expect(results(mira)).resolves.toEqual([
      "Add the stage “Contract sent”: done. The stages are Lead, Qualified, Proposal, Negotiation, and Contract sent.",
      "Another stage has this name already. Nothing was changed.",
      expect.stringContaining("Won and Lost are the ends of every deal."),
      "Rename the stage “Lead”: done. The stages are First talk, Qualified, Proposal, Negotiation, and Contract sent.",
      "This stage has deals. Say with dealsTo which stage gets them. Nothing was changed.",
      "Delete the stage “Qualified”: done. The stages are First talk, Proposal, Negotiation, and Contract sent.",
      `Order the stages: done. The stages are ${stages}.`,
      `Change the currency of all deals: done. The stages are ${stages}.`,
      "It is already so. Nothing was changed.",
    ]);
    const now = await listDeals(workspaceId);
    expect(now.deals).toMatchObject([{ stage: { name: "Proposal" } }]);

    // The rule is that of the agent, and what a person may do is that of the person.
    const target = await start([settings({ what: "currency", to: "EUR" })], jay);
    await expect(results(target)).resolves.toEqual([
      "Only the owner and admins can change this, and you work for neither here. Nothing was changed.",
    ]);
  });

  it("ask first, and show what a change does", async () => {
    const { workspaceId, start, addDeal } = await desk();
    await addDeal({}, "Qualified");
    const asked = await start([
      settings({ what: "deleteStage", stage: "qualified", dealsTo: "lead" }),
    ]);
    const card = await onlyCard(asked);
    expect(card.title).toBe("Delete the stage “Qualified”");
    await expect(contentOf(workspaceId, card.id)).resolves.toEqual({
      kind: "fields",
      fields: [{ name: "Deals", value: "1 → Lead" }],
    });
    await allow(owner, asked, card);
    await untilRun(owner, asked, "complete");
    const { stages, deals } = await listDeals(workspaceId);
    expect(stages.map(({ name }) => name)).toEqual(["Lead", "Proposal", "Negotiation"]);
    expect(deals).toMatchObject([{ stage: { name: "Lead" } }]);
  });
});
